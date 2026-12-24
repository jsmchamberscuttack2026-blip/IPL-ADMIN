"""Vercel Python serverless entrypoint for the IPL Auction Admin Panel API."""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from admin_server import AdminHandler


class handler(AdminHandler):
    """Vercel expects a BaseHTTPRequestHandler subclass named `handler`."""
    pass
