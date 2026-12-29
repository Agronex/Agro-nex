"""Single synchronous loopback worker for local-load.mjs, never deployed."""
import os
import sys
from wsgiref.simple_server import make_server

import psutil

sys.path.insert(0, os.getcwd())
from api.app import create_app

app = create_app()
process = psutil.Process()


@app.after_request
def memory_sample(response):
    mem = process.memory_info()
    response.headers["X-Test-RSS"] = str(mem.rss)
    response.headers["X-Test-Peak"] = str(getattr(mem, "peak_wset", mem.rss))
    return response


with make_server("127.0.0.1", 0, app) as server:
    print(server.server_port, flush=True)
    server.serve_forever()
