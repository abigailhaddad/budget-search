"""Serve site/ on this computer only: python serve.py, then open http://127.0.0.1:8765/"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Server(ThreadingHTTPServer):
    request_queue_size = 256  # a search asks for many small files at once


Server(("127.0.0.1", 8765), partial(SimpleHTTPRequestHandler, directory="site")).serve_forever()
