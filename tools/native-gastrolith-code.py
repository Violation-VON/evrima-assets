"""Inspect isolated server native function dispatch for the gravel interaction."""
import ctypes as C
from ctypes import wintypes as W
from pathlib import Path
import struct
import sys
import capstone
import pefile

def examine(pid, image, report):
    kernel = C.WinDLL("kernel32", use_last_error=True)
    psapi = C.WinDLL("psapi", use_last_error=True)
    kernel.OpenProcess.argtypes = [W.DWORD, W.BOOL, W.DWORD]
    kernel.OpenProcess.restype = W.HANDLE
    kernel.ReadProcessMemory.argtypes = [W.HANDLE, C.c_void_p, C.c_void_p, C.c_size_t, C.POINTER(C.c_size_t)]
    kernel.ReadProcessMemory.restype = W.BOOL
    psapi.EnumProcessModules.argtypes = [W.HANDLE, C.POINTER(C.c_void_p), W.DWORD, C.POINTER(W.DWORD)]
    psapi.EnumProcessModules.restype = W.BOOL
    process = kernel.OpenProcess(0x410, False, pid)
    if not process:
        raise C.WinError(C.get_last_error())
    def read(address, size):
        buf = C.create_string_buffer(size)
        n = C.c_size_t()
        if not kernel.ReadProcessMemory(process,address,buf,size,C.byref(n)) or n.value != size:
            raise C.WinError(C.get_last_error())
        return buf.raw

    try:
        modules = (C.c_void_p * 2048)()
        needed = W.DWORD()
        if not psapi.EnumProcessModules(process, modules, C.sizeof(modules), C.byref(needed)):
            raise C.WinError(C.get_last_error())
        base = modules[0]
        pe = pefile.PE(str(image), fast_load=True)
        text = next(s for s in pe.sections if s.Name.rstrip(b"\x00") == b".text")
        low, high = base + text.VirtualAddress, base + text.VirtualAddress + text.Misc_VirtualSize
        objects = {}
        for line in Path(str(report) + ".functions").read_text().splitlines():
            name, address = line.split("\t")
            objects[name] = read(int(address,16), 0x180)
        assert len(objects) == 5
        pointers = {}
        for offset in range(0,0x180,8):
            values = [struct.unpack_from("<Q", data, offset)[0] for data in objects.values()]
            if len(set(values)) == len(values) and all(low <= ptr < high for ptr in values):
                pointers[offset] = dict(zip(objects,values))
        if len(pointers) != 1:
            raise ValueError(f"Native dispatch pointer not uniquely established: {len(pointers)} candidates")
        offset, functions = next(iter(pointers.items()))
        md = capstone.Cs(capstone.CS_ARCH_X86,capstone.CS_MODE_64)
        md.detail = True
        pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_EXCEPTION"]])
        ends = {base+x.struct.BeginAddress:base+x.struct.EndAddress for x in pe.DIRECTORY_ENTRY_EXCEPTION}

        def disassemble(ptr, limit):
            end = min(ends.get(ptr, ptr+limit),ptr+limit)
            ins = list(md.disasm(read(ptr,end-ptr),ptr))
            return ins

        output = [f"Native dispatch pointer offset: {offset:#x}"]
        targets = set()
        for name, ptr in functions.items():
            output.append(f"THUNK {name} RVA {ptr-base:#x}")
            ins = disassemble(ptr, 256)
            for i in ins:
                output.append(f"{i.address-base:08x} {i.mnemonic} {i.op_str}")
                if i.mnemonic in ("call","jmp") and i.operands and i.operands[0].type == capstone.x86.X86_OP_IMM:
                    target = i.operands[0].imm
                    if low <= target < high:
                        targets.add(target)
                if i.mnemonic == "ret":
                    break
        for ptr in sorted(targets):
            output.append(f"TARGET RVA {ptr-base:#x}")
            for i in disassemble(ptr, 4096):
                output.append(f"{i.address-base:08x} {i.mnemonic} {i.op_str}")
        report.with_name("native-dispatch.txt").write_text("\n".join(output)+"\n",encoding="utf-8")
    finally:
        kernel.CloseHandle(process)

if __name__ == "__main__":
    examine(int(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
