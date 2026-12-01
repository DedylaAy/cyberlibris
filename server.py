#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CyberLibris High-Performance Dual-Stack (IPv4 + IPv6) Multi-Threaded Server & Live Book Relay
Дисциплина: Технологии программирования
Особенность: Потоковая ретрансляция книг из открытых источников в реальном времени.
Никаких файлов книг на локальном диске (Zero-Storage Policy).
"""

import http.server
import os
import sys
import socket
import urllib.parse
import json
import time
import datetime
import relay_service

PORT = 8080

# In-memory runtime cache (RAM only, never written to disk)
RELAY_MEMORY_CACHE = {}

DB_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'database.json')

def load_database():
    if not os.path.exists(DB_FILE):
        return {"users": [], "books": []}
    try:
        with open(DB_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception as e:
        sys.stderr.write(f"Error reading database.json: {e}\n")
        return {"users": [], "books": []}

def save_database(data):
    try:
        tmp_file = DB_FILE + '.tmp'
        with open(tmp_file, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(tmp_file, DB_FILE)
        return True
    except Exception as e:
        sys.stderr.write(f"Error saving database.json: {e}\n")
        return False

def add_server_audit_log(db, action, details, username='system'):
    logs = db.setdefault('auditLogs', [])
    log_entry = {
        'id': f'log_{int(time.time() * 1000)}',
        'timestamp': datetime.datetime.utcnow().isoformat() + 'Z',
        'user': username,
        'action': action,
        'details': details
    }
    logs.insert(0, log_entry)
    if len(logs) > 300:
        db['auditLogs'] = logs[:300]
    return log_entry

class CyberLibrisHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 15

    def end_headers(self):
        # Enable CORS and disable caching
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, HEAD')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Connection', 'close')
        super().end_headers()

    def send_json(self, data, status=200):
        response_bytes = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(response_bytes)))
        self.end_headers()
        self.wfile.write(response_bytes)

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_HEAD(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/plain; charset=utf-8')
        self.end_headers()

    def do_GET(self):
        # Serve custom CyberLibris favicon icon for /favicon.ico or /favicon.png
        if self.path in ('/favicon.ico', '/favicon.png', '/favicon.svg'):
            fav_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'favicon.svg')
            if os.path.exists(fav_path):
                try:
                    with open(fav_path, 'rb') as f:
                        fav_bytes = f.read()
                    self.send_response(200)
                    self.send_header('Content-Type', 'image/svg+xml; charset=utf-8')
                    self.send_header('Content-Length', str(len(fav_bytes)))
                    self.end_headers()
                    self.wfile.write(fav_bytes)
                    return
                except Exception:
                    pass
            self.send_response(204)
            self.end_headers()
            return

        parsed_url = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed_url.query)

        # Health check for remote hosting platforms (Render, etc.)
        if parsed_url.path == '/health':
            response_bytes = json.dumps(
                {"status": "ok", "service": "CyberLibris"},
                ensure_ascii=False
            ).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(response_bytes)))
            self.end_headers()
            self.wfile.write(response_bytes)
            return

        # ----------------------------------------------------
        # API: Пользователи & Журнал Событий (Cross-browser sync)
        # ----------------------------------------------------
        if parsed_url.path == '/api/users':
            db = load_database()
            self.send_json({
                "success": True,
                "users": db.get("users", []),
                "auditLogs": db.get("auditLogs", [])
            })
            return

        if parsed_url.path == '/api/audit-logs':
            db = load_database()
            self.send_json({
                "success": True,
                "auditLogs": db.get("auditLogs", [])
            })
            return

        if parsed_url.path == '/api/health':
            self.send_json({"status": "ok", "timestamp": datetime.datetime.utcnow().isoformat() + "Z"})
            return

        # ----------------------------------------------------
        # API: Потоковая ретрансляция книги из внешнего источника
        # ----------------------------------------------------
        if parsed_url.path == '/api/relay/stream':
            provider = params.get('provider', ['wikisource'])[0]
            page = params.get('page', [''])[0]
            lang = params.get('lang', ['ru'])[0]
            identifier = params.get('identifier', [''])[0]
            max_chapters = int(params.get('max_chapters', [15])[0])

            cache_key = f"{provider}:{lang}:{page or identifier}"
            if cache_key in RELAY_MEMORY_CACHE:
                result_data = RELAY_MEMORY_CACHE[cache_key]
            else:
                if provider == 'archive' and identifier:
                    result_data = relay_service.stream_archive_book(identifier)
                else:
                    result_data = relay_service.stream_wikisource_book(page, lang=lang, max_subchapters=max_chapters)

                if result_data and result_data.get('success'):
                    RELAY_MEMORY_CACHE[cache_key] = result_data

            if not result_data:
                result_data = {
                    "success": False,
                    "error": f"Не удалось ретранслировать книгу из {provider} ({page})"
                }

            self.send_json(result_data)
            return

        # ----------------------------------------------------
        # API: Сквозной живой поиск по открытым библиотекам
        # ----------------------------------------------------
        if parsed_url.path == '/api/relay/search':
            query = params.get('q', [''])[0]
            lang = params.get('lang', ['ru'])[0]
            results = relay_service.search_live_books(query, lang=lang) if query else []
            self.send_json({"success": True, "results": results})
            return

        super().do_GET()

    def do_POST(self):
        parsed_url = urllib.parse.urlparse(self.path)
        content_length = int(self.headers.get('Content-Length', 0))
        post_data = self.rfile.read(content_length) if content_length > 0 else b'{}'
        try:
            payload = json.loads(post_data.decode('utf-8'))
        except Exception:
            payload = {}

        # ----------------------------------------------------
        # API: Регистрация нового читателя (сохранение в database.json)
        # ----------------------------------------------------
        if parsed_url.path == '/api/register':
            username = str(payload.get('username', '')).strip()
            password = str(payload.get('password', '')).strip()
            display_name = str(payload.get('displayName', '')).strip() or username
            avatar = str(payload.get('avatar', '🌱')).strip() or '🌱'

            if len(username) < 3:
                self.send_json({"success": False, "message": "Логин должен содержать не менее 3 символов!"}, 400)
                return
            if len(password) < 4:
                self.send_json({"success": False, "message": "Пароль должен содержать не менее 4 символов!"}, 400)
                return

            db = load_database()
            users = db.setdefault('users', [])
            for u in users:
                if u.get('username', '').lower() == username.lower():
                    self.send_json({"success": False, "message": "Пользователь с таким логином уже существует!"}, 400)
                    return

            user_id = f"usr_{int(time.time() * 1000)}"
            new_user = {
                "id": user_id,
                "username": username,
                "passwordHash": password,
                "role": "user",
                "displayName": display_name,
                "avatar": avatar,
                "avatarFrame": "frame-default",
                "profileBg": "bg-starter",
                "customBg": "theme-steam",
                "particleShape": "dust",
                "title": "🌱 Новичок Библиотеки",
                "motto": "Только начинаю путь в мире книг...",
                "level": 1,
                "xp": 0,
                "lumens": 150,
                "registeredAt": datetime.datetime.utcnow().isoformat() + "Z",
                "stats": {
                    "booksRead": 0,
                    "readTimeMinutes": 0,
                    "gamesWon": 0,
                    "speedRecordWPM": 0,
                    "cryptorSolved": 0,
                    "memoryFlips": 0,
                    "currentStreak": 1
                },
                "badges": ["book_first_page"],
                "unlockedCosmetics": {
                    "frames": ["frame-default"],
                    "backgrounds": ["theme-steam"],
                    "profileBgs": ["bg-starter"],
                    "ambients": ["off"],
                    "particles": ["dust", "auto"],
                    "avatars": [avatar, "📖"],
                    "titles": ["novice", "🌱 Новичок Библиотеки"]
                },
                "readingProgress": {},
                "bookmarks": [],
                "friends": []
            }

            users.append(new_user)
            add_server_audit_log(db, 'USER_REGISTERED', f'Новый читатель зарегистрирован: @{username} ({display_name})', username)
            save_database(db)
            sys.stderr.write(f"[CyberLibris] Registered new user @{username} ({user_id})\n")
            self.send_json({"success": True, "user": new_user})
            return

        # ----------------------------------------------------
        # API: Авторизация пользователя
        # ----------------------------------------------------
        if parsed_url.path == '/api/login':
            username = str(payload.get('username', '')).strip()
            password = str(payload.get('password', '')).strip()

            db = load_database()
            users = db.get('users', [])
            found = None
            for u in users:
                if u.get('username', '').lower() == username.lower():
                    found = u
                    break

            if not found:
                self.send_json({"success": False, "message": "Пользователь с таким логином не найден!"}, 404)
                return
            if found.get('passwordHash') != password:
                self.send_json({"success": False, "message": "Неверный пароль!"}, 401)
                return

            add_server_audit_log(db, 'USER_LOGIN', f'Вход в систему: @{found.get("username")} ({found.get("role", "user").upper()})', found.get('username'))
            save_database(db)
            self.send_json({"success": True, "user": found})
            return

        # ----------------------------------------------------
        # API: Выход пользователя (фиксация в журнале)
        # ----------------------------------------------------
        if parsed_url.path == '/api/logout':
            username = str(payload.get('username', 'reader')).strip()
            db = load_database()
            add_server_audit_log(db, 'USER_LOGOUT', f'Выход читателя: @{username}', username)
            save_database(db)
            self.send_json({"success": True})
            return

        # ----------------------------------------------------
        # API: Обновление пользователя (роли, люмены)
        # ----------------------------------------------------
        if parsed_url.path == '/api/users/update':
            user_id = payload.get('userId')
            new_role = payload.get('role')
            lumens_delta = payload.get('lumensDelta')
            lumens_abs = payload.get('lumens')
            friends_list = payload.get('friends')
            unlocked_cosmetics = payload.get('unlockedCosmetics')

            db = load_database()
            users = db.get('users', [])
            target = None
            for u in users:
                if u.get('id') == user_id or u.get('username') == user_id:
                    target = u
                    break

            if not target:
                snapshot = payload.get('userSnapshot')
                if isinstance(snapshot, dict) and (snapshot.get('id') == user_id or snapshot.get('username') == user_id):
                    target = dict(snapshot)
                    users.append(target)
                else:
                    self.send_json({"success": False, "message": "Пользователь не найден"}, 404)
                    return

            # Защита Создателя от изменения роли
            if target.get('username', '').lower() == 'ded' and new_role and new_role != 'creator':
                self.send_json({"success": False, "message": "Нельзя изменить роль Создателя!"}, 403)
                return

            if new_role:
                target['role'] = new_role
                add_server_audit_log(db, 'USER_ROLE_CHANGED', f'Роль @{target.get("username")} изменена на [{new_role.upper()}]', 'ded')
            if lumens_delta is not None:
                target['lumens'] = max(0, (target.get('lumens', 0) or 0) + int(lumens_delta))
                add_server_audit_log(db, 'LUMENS_GRANTED', f'Начислено +{lumens_delta} ⬡ читателю @{target.get("username")} (Баланс: {target["lumens"]} ⬡)', 'ded')
            if lumens_abs is not None:
                target['lumens'] = max(0, int(lumens_abs))
            if isinstance(friends_list, list):
                target['friends'] = [str(f) for f in friends_list]
            if isinstance(unlocked_cosmetics, dict):
                target['unlockedCosmetics'] = unlocked_cosmetics

            save_database(db)
            self.send_json({"success": True, "user": target})
            return

        self.send_json({"error": "Not Found"}, 404)

    def guess_type(self, path):
        if path.endswith('.js'):
            return 'application/javascript; charset=utf-8'
        if path.endswith('.json'):
            return 'application/json; charset=utf-8'
        if path.endswith('.css'):
            return 'text/css; charset=utf-8'
        if path.endswith('.html'):
            return 'text/html; charset=utf-8'
        return super().guess_type(path)

    def log_message(self, format, *args):
        # Clean timestamp logging
        sys.stderr.write(f"[{self.log_date_time_string()}] {format % args}\n")

class DualStackThreadingServer(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6
    daemon_threads = True
    allow_reuse_address = True

    def server_bind(self):
        try:
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        except (AttributeError, OSError):
            pass
        super().server_bind()

class IPv4ThreadingServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

def run_server(port):
    # Cloud hosts provide PORT and expect the service to bind to 0.0.0.0.
    if os.environ.get("PORT", "").isdigit():
        try:
            return IPv4ThreadingServer(('0.0.0.0', port), CyberLibrisHandler)
        except Exception as exc:
            print(f"[Server] Could not bind to hosting port {port}: {exc}")
            return None

    # Local development: prefer dual-stack, then fall back to IPv4.
    try:
        return DualStackThreadingServer(('::', port), CyberLibrisHandler)
    except Exception:
        try:
            return IPv4ThreadingServer(('0.0.0.0', port), CyberLibrisHandler)
        except Exception as exc:
            print(f"[Server] Could not bind to port {port}: {exc}")
            return None

def main():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))

    # Hosting platforms (including Render) provide the required port in PORT.
    env_port = os.environ.get("PORT", "").strip()
    target_port = int(env_port) if env_port.isdigit() else PORT

    # An explicit command-line argument is useful for local development.
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        target_port = int(sys.argv[1])

    httpd = run_server(target_port)

    # Keep local fallback ports, but never silently switch away from a cloud PORT.
    if not httpd and not env_port:
        for fallback_port in range(8081, 8090):
            httpd = run_server(fallback_port)
            if httpd:
                target_port = fallback_port
                break

    if not httpd:
        print(f"Error: Could not bind to required port {target_port}.")
        sys.exit(1)

    print(f"CyberLibris server running on 0.0.0.0:{target_port}")
    sys.stdout.flush()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server...")
    finally:
        httpd.server_close()

if __name__ == '__main__':
    main()
