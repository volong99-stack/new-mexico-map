"""Start the local background checker without opening a console."""
import sys
from pathlib import Path
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).absolute().parent))
from helper import serve

try:
    serve()
except OSError as e:
    if getattr(e, 'winerror', None) != 10048:
        raise
