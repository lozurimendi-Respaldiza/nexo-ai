"""Mueve ficheros a la Papelera de Reciclaje de Windows usando la API del
sistema (SHFileOperation), sin borrado permanente.

Uso: python scripts/trash_local_files.py <ruta> [<ruta> ...]
"""
import ctypes
import os
import sys
from ctypes import wintypes

FO_DELETE = 0x0003
FOF_SILENT = 0x0004
FOF_ALLOWUNDO = 0x0040
FOF_NOCONFIRMATION = 0x0010
FOF_NOERRORUI = 0x0400
FOF_WANTNUKEWARNING = 0x4000


class SHFILEOPSTRUCT(ctypes.Structure):
    _fields_ = [
        ("hwnd", wintypes.HWND),
        ("wFunc", wintypes.UINT),
        ("pFrom", ctypes.c_wchar_p),
        ("pTo", ctypes.c_wchar_p),
        ("fFlags", wintypes.WORD),
        ("fAnyOperationsAborted", wintypes.BOOL),
        ("hNameMappings", ctypes.c_void_p),
        ("lpszProgressTitle", ctypes.c_wchar_p),
    ]


def trash(path: str) -> bool:
    src = os.path.abspath(path)
    # SHFileOperation requiere un buffer doblemente terminado en NUL.
    double_nul = src + "\0\0"
    op = SHFILEOPSTRUCT()
    op.hwnd = None
    op.wFunc = FO_DELETE
    op.pFrom = ctypes.cast(ctypes.create_unicode_buffer(double_nul), ctypes.c_wchar_p)
    op.pTo = None
    op.fFlags = (
        FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI | FOF_WANTNUKEWARNING
    )
    op.fAnyOperationsAborted = False
    op.hNameMappings = None
    op.lpszProgressTitle = None

    result = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    return result == 0 and not op.fAnyOperationsAborted


def main() -> int:
    if len(sys.argv) < 2:
        print("Uso: python scripts/trash_local_files.py <ruta> [<ruta> ...]")
        return 1

    failures = 0
    for target in sys.argv[1:]:
        if not os.path.exists(target):
            print(f"  no existe: {target}")
            continue
        if trash(target):
            print(f"  enviado a la papelera: {target}")
        else:
            print(f"  NO se pudo enviar a la papelera: {target}")
            failures += 1

    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
