"""Locate native callers of the verified gastrolith dispatch on build 27525464."""
import bisect
import re
import struct
import sys
from pathlib import Path
import capstone
import pefile

image = Path(sys.argv[1])
output = Path(sys.argv[2])
pe = pefile.PE(str(image), fast_load=True)
pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_EXCEPTION"]])
section = next(s for s in pe.sections if s.Name.rstrip(b"\x00") == b".text")
code = section.get_data()
text_start = section.VirtualAddress
base = pe.OPTIONAL_HEADER.ImageBase
functions = sorted((x.struct.BeginAddress,x.struct.EndAddress) for x in pe.DIRECTORY_ENTRY_EXCEPTION)
starts = [p[0] for p in functions]
md = capstone.Cs(capstone.CS_ARCH_X86,capstone.CS_MODE_64)
md.detail = True

# Native RVAs obtained from reflected UFunction dispatch on this exact build.
targets = {
    0x5b26970: "StartGastrolithHungerDeplet",
    0x5783860: "FireTypeTrace",
    0x5794b80: "FireTypeTrace helper",
    0x5786160: "Graze",
}
hits = []
for m in re.finditer(rb"[\xe8\xe9]",code):
    i=m.start()
    if i+5>len(code):break
    rva = text_start+i
    target=rva+5+struct.unpack_from("<i",code,i+1)[0]
    if target in targets:
        pos=bisect.bisect_right(starts,rva)-1
        if pos<0 or rva>=functions[pos][1]:
            continue
        start,end=functions[pos]
        instructions=list(md.disasm(pe.get_data(start,end-start),base+start))
        exact=next((x for x in instructions if x.address-base==rva and x.mnemonic in ("call","jmp")
                    and x.operands and x.operands[0].type==capstone.x86.X86_OP_IMM
                    and x.operands[0].imm==base+target),None)
        if exact:
            hits.append((target,rva,start,end))
lines=[]
for target,rva,start,end in hits:
    lines.append(f"CALLER {targets[target]} at RVA {rva:#x}; function {start:#x}..{end:#x}")
    # Windows unwind ranges may be split. Include adjacent native code for branch context.
    high=min(start+0x4000, max(end,rva+0x400))
    for ins in md.disasm(pe.get_data(start,high-start),base+start):
        lines.append(f"{ins.address-base:08x} {ins.mnemonic} {ins.op_str}")
for target,name in targets.items():
    lines.append(f"FUNCTION {name} RVA {target:#x}")
    for ins in md.disasm(pe.get_data(target,0x2200),base+target):
        lines.append(f"{ins.address-base:08x} {ins.mnemonic} {ins.op_str}")
output.write_text("\n".join(lines)+"\n",encoding="utf-8")
for hit in hits:
    print(targets[hit[0]],"caller",hex(hit[1]),"function",hex(hit[2]),hex(hit[3]))
