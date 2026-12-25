#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
水鱼 · 本地服务器启动器（零依赖，仅用 Python 标准库）

用法：
    双击本文件，或命令行：
        python start_server.py                 # 默认 8123 端口，自动打开浏览器
        python start_server.py --port 9000     # 换端口
        python start_server.py --no-browser    # 不自动打开浏览器
        python start_server.py --ip 192.168.1.8  # 手动指定对外展示的局域网 IP（多网卡时用）

启动后：
    本机玩：      http://127.0.0.1:8123/index.html
    局域网玩：    http://<本机IP>:8123/index.html   （手机 / 其他电脑连同一 WiFi 即可）
停止：在本窗口按 Ctrl+C。
"""

import argparse
import os
import socket
import subprocess
import sys
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(SimpleHTTPRequestHandler):
    """静态文件服务；显式指定 MIME，避免 Windows 注册表把 .js 映射错"""

    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map)
    extensions_map.update({
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.svg': 'image/svg+xml',
        '.txt': 'text/plain; charset=utf-8',
        '.md': 'text/plain; charset=utf-8',
    })

    def log_message(self, fmt, *args):  # 精简访问日志
        sys.stdout.write('  %s  %s\n' % (self.address_string(), fmt % args))


VIRTUAL_NIC_KEYS = ('vethernet', 'vmware', 'virtualbox', 'hyper-v', 'wsl', 'loopback', 'tap', 'bluetooth')


def default_route_ip():
    """默认路由所在网卡的 IP——通常就是其他设备能访问的真实网卡。
    UDP「连接」只用于确定出口网卡，不会真的发数据。"""
    for target in ('192.168.1.1', '8.8.8.8', '10.0.0.1'):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect((target, 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith('127.'):
                return ip
        except OSError:
            pass
        finally:
            s.close()
    return None


def windows_nic_ips():
    """解析 ipconfig，返回 [(网卡名, IP)]，用于识别并剔除虚拟网卡"""
    try:
        out = subprocess.check_output(['ipconfig'], text=True, errors='ignore')
    except Exception:
        return []
    res, name = [], ''
    for raw in out.splitlines():
        line = raw.strip()
        if not line:
            continue
        low = line.lower()
        if ('adapter' in low or '适配器' in line) and line.endswith(':'):
            name = line
        elif 'ipv4' in low and ':' in line:
            ip = line.split(':')[-1].strip()
            if ip and not ip.startswith('127.') and not ip.startswith('169.254.'):
                res.append((name, ip))
    return res


def lan_ips():
    """返回 (IP 列表, 推荐 IP)：真实网卡在前、虚拟网卡在后，默认路由网卡置顶"""
    found = []
    nics = windows_nic_ips()
    if nics:
        real = [ip for name, ip in nics if not any(k in name.lower() for k in VIRTUAL_NIC_KEYS)]
        virtual = [ip for name, ip in nics if any(k in name.lower() for k in VIRTUAL_NIC_KEYS)]
        found = real + virtual
    if not found:  # 非 Windows 或 ipconfig 不可用时退回 socket 方式
        try:
            for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
                ip = info[4][0]
                if not ip.startswith('127.'):
                    found.append(ip)
        except OSError:
            pass

    seen, out = set(), []
    for ip in found:
        if ip.startswith('169.254.') or ip in seen:
            continue
        seen.add(ip)
        out.append(ip)

    best = default_route_ip()
    if best in out:
        out.remove(best)
        out.insert(0, best)
    return out, best


def main():
    try:
        sys.stdout.reconfigure(line_buffering=True)  # 日志立即输出，便于观察启动信息
    except Exception:
        pass
    ap = argparse.ArgumentParser(description='水鱼 · 本地局域网服务器')
    ap.add_argument('--port', type=int, default=8123, help='监听端口，默认 8123')
    ap.add_argument('--host', default='0.0.0.0', help='监听地址，默认 0.0.0.0（允许局域网访问）')
    ap.add_argument('--no-browser', action='store_true', help='不自动打开浏览器')
    ap.add_argument('--ip', default=None, help='手动指定对外展示的局域网 IP（多网卡 / 虚拟网卡干扰时使用）')
    args = ap.parse_args()

    handler = partial(Handler, directory=ROOT)
    try:
        httpd = ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as e:
        print('[启动失败] 端口 %d：%s' % (args.port, e))
        print('可以换个端口再试：python start_server.py --port %d' % (args.port + 1))
        sys.exit(1)

    local_url = 'http://127.0.0.1:%d/index.html' % args.port
    if args.ip:
        ips, best = [args.ip], args.ip
    else:
        ips, best = lan_ips()

    print('=' * 62)
    print('  水鱼 · 夜宵局  本地服务器已启动（目录：%s）' % ROOT)
    print('-' * 62)
    print('  本机游玩：    %s' % local_url)
    if ips:
        for i, ip in enumerate(ips):
            tag = '（推荐，真实网卡）' if (i == 0 and ip == best) else ''
            print('  局域网游玩：  http://%s:%d/index.html %s' % (ip, args.port, tag))
        print('  （手机 / 其他电脑连接同一 WiFi，用上面的局域网地址；虚拟网卡地址可忽略）')
        print('  地址不对时可手动指定：python start_server.py --ip 你的局域网IP')
    else:
        print('  未检测到局域网 IP，可用 ipconfig 查看后用 --ip 指定')
    # 历史版本只在开发目录里有；GitHub 发布包里不含 versions/，就不要印一个 404 地址
    if os.path.isdir(os.path.join(ROOT, 'versions')):
        print('  历史版本：    http://<上述地址>:<端口>/versions/v1.2.1/index.html')
    print('-' * 62)
    print('  停止服务：在本窗口按 Ctrl+C')
    print('  局域网打不开时，请检查 Windows 防火墙是否放行 %d 端口' % args.port)
    print('=' * 62)

    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(local_url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\n已停止服务。')
    finally:
        httpd.server_close()


if __name__ == '__main__':
    main()
