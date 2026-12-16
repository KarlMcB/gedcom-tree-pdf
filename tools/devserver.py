import http.server, os, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))   # always serve the project folder
class H(http.server.SimpleHTTPRequestHandler):
    def do_PUT(self):
        n = int(self.headers.get('Content-Length', 0))
        name = os.path.basename(self.path) or 'upload.bin'
        os.makedirs('out', exist_ok=True)
        with open(os.path.join('out', name), 'wb') as f: f.write(self.rfile.read(n))
        self.send_response(200); self.send_header('Access-Control-Allow-Origin', '*'); self.end_headers(); self.wfile.write(b'ok')
    def do_OPTIONS(self):
        self.send_response(204)
        for k, v in [('Access-Control-Allow-Origin', '*'), ('Access-Control-Allow-Methods', 'PUT,GET'), ('Access-Control-Allow-Headers', '*')]: self.send_header(k, v)
        self.end_headers()
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()
