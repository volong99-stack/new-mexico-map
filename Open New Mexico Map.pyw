"""Open the public file with its native checker, without installing a service."""
from pathlib import Path
import sys
import webbrowser

sys.dont_write_bytecode = True
root = Path(__file__).absolute().parent
sys.path.insert(0, str(root / "mapfresh"))
from helper import serve


def show():
    webbrowser.open((root / "index.html").as_uri())


try:
    serve(opened=show)
except (OSError, ValueError, RuntimeError):
    # An existing checker may own the port, or this is a read-only mirror.
    # The page checks the per-copy session and shows any limitation.
    show()
