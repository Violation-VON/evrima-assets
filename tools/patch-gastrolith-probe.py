from pathlib import Path
p=Path("tools/pipeline.py")
s=p.read_text()
needle="                    print(f'Extracted native game data and generated {source.name}', flush=True)"
assert s.count(needle)==1
p.write_text(s.replace(needle, "                    subprocess.run([sys.executable, TOOLS/'native-gastrolith-code.py', str(proc.pid), shipping, game_data], check=True)\n"+needle))
