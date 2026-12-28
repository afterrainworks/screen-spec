"""Run from pilot: python tests/ui.py app/decision.mjs."""
import os
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copyfile
from sys import argv
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript"}

    def log_message(self, *args):
        pass


def check_transactions(page):
    def stored():
        return page.evaluate("JSON.parse(localStorage.getItem('TR01.mock.r2'))")

    def result(code):
        expect(page.locator('#message')).to_have_text(
            re.compile('^' + code + r'\s'))

    def reset():
        with page.expect_navigation():
            page.click('#reset')
        expect(page.locator('#status')).to_have_text('下書き')
        assert stored() is None

    def approve(reservations, body):
        before = stored()
        assert before['reservations'] == reservations
        assert before['pending'] == body and before['version'] == 'v1'
        assert before['current'] == {'name': '試験 一郎', 'alt': 'old@example.invalid'}
        page.reload()
        expect(page.locator('#status')).to_have_text('承認待ち')
        expect(page.locator('#current')).to_contain_text('試験 一郎')
        page.select_option('#actor', 'B')
        page.click('#approve')
        assert stored()['current'] == before['current']
        page.select_option('#actor', 'A')
        page.check('#checked')
        page.click('#approve')
        assert stored()['current'] == before['current']
        page.select_option('#actor', 'B')
        page.click('#approve')
        result('APPROVE')
        page.reload()
        expect(page.locator('#status')).to_have_text('承認済み')
        expect(page.locator('#current')).to_contain_text(body['name'])
        after = stored()
        assert after['version'] == 'v2' and after['approvedBy'] == 'B'
        assert after['current'] == body and after['pending'] is None
        assert after['reservations'] == reservations

    page.fill('#name', 'あ' * 33)
    page.click('#submit')
    assert stored()['reservations'] == 0
    page.fill('#name', '  試験 二郎  ')
    page.fill('#alt', '   ')
    page.click('#submit')
    result('SUBMIT')
    approve(1, {'name': '試験 二郎', 'alt': None})
    reset()
    page.click('#timeout')
    result('SUBMIT')
    page.reload()
    page.check('#confirmed')
    for evidence, reviewer in [('old', 'B'), ('none', 'B'), ('failed', ''), ('failed', 'A')]:
        page.select_option('#evidence', evidence)
        page.select_option('#review', reviewer)
        page.click('#retry')
        result('HOLD')
        assert stored()['reservations'] == 1 and stored()['pending'] is None
    page.select_option('#review', 'B')
    page.click('#retry')
    result('RETRY')
    approve(2, {'name': '試験 太郎', 'alt': 'test@example.invalid'})
    reset()
    page.click('#timeout')
    page.select_option('#evidence', 'done')
    page.click('#retry')
    result('DONE')
    assert stored()['reservations'] == 1 and stored()['pending']


def run(policy):
    with TemporaryDirectory() as directory:
        copyfile(ROOT / 'app/index.html', Path(directory) / 'index.html')
        copyfile(policy, Path(directory) / 'decision.mjs')
        with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=directory)) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw:
                    browser = pw.chromium.launch(executable_path=os.getenv('CHROME'))
                    page = browser.new_page()
                    errors = []
                    page.on('pageerror', lambda exc: errors.append(str(exc)))
                    page.set_default_timeout(5000)
                    page.goto(f'http://127.0.0.1:{server.server_port}/')
                    assert not errors, errors
                    check_transactions(page)
                    assert not errors, errors
                    browser.close()
            finally:
                server.shutdown()
                thread.join()
    print(f'PASS {policy} | submit → approve → reload | stale HOLD → RETRY → approve → reload | DONE without resend')


if __name__ == '__main__':
    run(argv[1])
