"""Inspect an already generated viewer, without downloading or decoding the game."""
import argparse,collections,json,math,os,struct,threading,functools,shutil
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
def inspect(root):
    m=json.loads((root/"manifest.json").read_text())
    cats=collections.Counter(); counts=collections.Counter(); low=[float("inf")]*3; high=[-float("inf")]*3
    terrain_low=low.copy();terrain_high=high.copy(); outliers=[]
    for c in m["chunks"]:
        lo,hi=c["bounds"]
        low=[min(a,b) for a,b in zip(low,lo)];high=[max(a,b) for a,b in zip(high,hi)]
        cats.update(c["overview"].keys())
        if "terrain" in c["overview"]:
            terrain_low=[min(a,b) for a,b in zip(terrain_low,lo)];terrain_high=[max(a,b) for a,b in zip(terrain_high,hi)]
        if any(abs(x)>700000 for x in lo[:2]+hi[:2]) or any(abs(x)>200000 for x in [lo[2],hi[2]]):
            outliers.append({"id":c["id"],"bounds":c["bounds"],"overview":list(c["overview"])})
        for v in c["overview"].values():
            p=root/v["file"]
            if not p.is_file():counts["missing_overview"]+=1
            else:
                with p.open("rb") as f:
                    magic,nv,nf,sz=struct.unpack("<4sIII",f.read(16))
                if magic!=b"WG01" or p.stat().st_size!=16+12*nv+3*nf*sz:counts["bad_mesh"]+=1
                counts["overview_triangles"]+=nf
    return {"chunks":len(m["chunks"]),"assets":len(m["assets"]),"bounds_usd_cm":[low,high],
      "terrain_chunk_bounds_usd_cm":[terrain_low,terrain_high],"categories":dict(cats),"stats":dict(counts),
      "outlier_chunks":len(outliers),"outlier_examples":sorted(outliers,key=lambda c:max(abs(v) for b in c["bounds"] for v in b),reverse=True)[:30]}
def capture(browser,url,name,output):
    page=browser.new_page(viewport={"width":1280,"height":900})
    logs=[]; failures=[]
    page.on("pageerror",lambda e:logs.append(str(e)))
    page.on("console",lambda msg:logs.append(msg.text) if msg.type=="error" else None)
    page.on("requestfailed",lambda req:failures.append({"url":req.url,"failure":req.failure}))
    page.goto(url,wait_until="domcontentloaded",timeout=60000)
    page.wait_for_timeout(45000)
    data={"status":page.locator("#status").inner_text(),"debug":page.evaluate("window.__gatewayDebug || null"),"errors":logs[:30],"failed_requests":failures[:30]}
    page.screenshot(path=str(output/(name+".png")))
    page.close()
    return data
def main():
    a=argparse.ArgumentParser()
    a.add_argument("root",type=Path);a.add_argument("output",type=Path);a.add_argument("patch",type=Path)
    x=a.parse_args();root=x.root.resolve();out=x.output.resolve();out.mkdir(parents=True,exist_ok=True)
    report=inspect(root)
    (out/"diagnostics.json").write_text(json.dumps(report,indent=2))
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(SimpleHTTPRequestHandler,directory=str(root)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}/"
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,args=["--no-sandbox","--enable-unsafe-swiftshader","--use-angle=swiftshader"])
            report["original"]=capture(browser,url,"original",out)
            shutil.copyfile(x.patch,root/"viewer.js")
            report["candidate"]=capture(browser,url,"candidate",out)
            browser.close()
        (out/"diagnostics.json").write_text(json.dumps(report,indent=2))
        shutil.copyfile(x.patch,out/"viewer.js")
    finally:server.shutdown()
if __name__=="__main__":main()
