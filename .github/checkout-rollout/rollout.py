"""Read-only trial report for #259. Never execute code from historical PRs."""
import json
import os
import subprocess
from datetime import datetime
from statistics import median

START = '2026-12-26T18:33:17Z'  # #287 merged
STEPS = ('Build isolated base and head',
         'Compare every PR including Markdown and unknown impact',
         'Report first differences')
ROOT = 'https://github.com/afterrainworks/screen-spec'


def assess(prs, runs):
    rows = []
    for pr in prs:
        n = pr['number']
        history = sorted((r for r in runs if r['number'] == n),
                         key=lambda r: (r['time'], r['id'], r['attempt']))
        if pr['created_at'] <= START and not history:
            continue
        start = pr['created_at'] if pr['created_at'] > START else history[0]['time']
        problems = set()
        results = {}
        attempts = {}
        for r in history:
            if r['attempt'] != attempts.get(r['id'], 0) + 1:
                problems.add('試行未観測')
            attempts[r['id']] = r['attempt']
            if r['status'] not in ('成功', '失敗'):
                problems.add('必須未観測')
            else:
                results.setdefault(r['sha'], set()).add(r['status'])
        if any(len(values) > 1 for values in results.values()):
            problems.add('同一SHA反転・要調査')
        if history and not history[0]['seconds']:
            problems.add('初回時間未観測')
        if not history or history[-1]['sha'] != pr['head']['sha']:
            problems.add('最終SHA未観測')
        elif history[-1]['status'] != '成功' or not history[-1]['seconds']:
            problems.add('最終結果要確認')
        rows.append((start, n, history, sorted(problems)))
    rows = sorted(rows)[-10:]
    return dict(rows=rows, ready=len(rows) == 10 and not any(row[3] for row in rows))


def summarize(result):
    rows = result['rows']
    decision = '必須化を提案可' if result['ready'] else '試行継続'
    lines = [f"## #259 注文照合　{decision}（{len(rows)}/10 PR）",
             '直近の対象PRを初出順に表示。保護設定の変更なし。反転は同一headでの成功と失敗の混在。',
             '', '|PR|初回からの履歴（SHA・試行） 待機 / ビルド / 照合 / 全体 秒|保留理由|', '|---|---|---|']
    samples = []
    flips = missing = retries = 0
    for _, n, history, problems in rows:
        links = []
        for r in history:
            a = r['attempt']
            retries += int(a > 1)
            label = '再実行' if a > 1 else '初回'
            url = f"{ROOT}/actions/runs/{r['id']}/attempts/{a}"
            timing = ' / '.join(f'{t:g}' for t in r['seconds']) if r['seconds'] else '—'
            links.append(f"[{r['sha'][:7]} {label}{a} {r['status']}]({url}) {timing}")
        flips += any('反転' in p for p in problems)
        missing += any('未観測' in p for p in problems)
        lines.append(f"|[#{n}]({ROOT}/pull/{n})|{' → '.join(links) or 'なし'}|{'、'.join(problems) or 'なし'}|")
        if history and history[0]['seconds']:
            samples.append(history[0]['seconds'])
    lines += ['', f'反転 {flips} PR、未観測 {missing} PR、再実行 {retries} 回。',
              f'初回の時間（{len(samples)}/{len(rows)}件、秒）。欠測は補完しない。',
              '', '|区間|中央値|最大|', '|---|---:|---:|']
    for name, values in zip(('待機', '両版ビルド', '通常照合と報告', 'ジョブ全体'), zip(*samples)):
        lines.append(f'|{name}|{median(values):g}|{max(values)}|')
    lines += ['', f'[導入時の同一runner各5回]({ROOT}/issues/115#issuecomment-8100324210) は中央値差 +4.015秒（予算 +15秒）。',
              f'[受入試験と計測条件]({ROOT}/issues/259)。照合内容や予算が変わった場合は再計測してから判断。']
    return '\n'.join(lines)


def elapsed(start, end):
    value = (datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds()
    if value < 0:
        raise ValueError('時刻の順序が不正')
    return value


def measure(run, jobs):
    unknown = ('未観測', None)
    matches = [j for j in jobs if j['name'] == 'compare']
    if len(matches) != 1:
        return unknown
    job = matches[0]
    steps = {s['name']: s for s in job['steps']}
    if any(steps.get(k, {}).get('conclusion') != 'success' for k in STEPS[:2]):
        return unknown
    verdict = steps.get(STEPS[2], {}).get('conclusion')
    if verdict not in ('success', 'failure'):
        return unknown
    if job['conclusion'] != verdict or run['conclusion'] != verdict:
        return unknown
    build, check, report = (steps[k] for k in STEPS)
    try:
        start = run['created_at'] if run.get('run_attempt', 1) == 1 else run['run_started_at']
        return ('成功' if verdict == 'success' else '未観測'), [
            elapsed(start, job['started_at']),
            elapsed(build['started_at'], build['completed_at']),
            elapsed(check['started_at'], report['completed_at']),
            elapsed(job['started_at'], job['completed_at']),
        ]
    except (TypeError, KeyError, ValueError):
        return unknown


def pages(get, path, key=None):
    for page in range(1, 101):
        sep = '&' if '?' in path else '?'
        data = get(f'{path}{sep}per_page=100&page={page}')
        items = data[key] if key else data
        yield from items
        if len(items) < 100:
            return
    raise RuntimeError('取得上限。履歴の範囲を要確認')


def api(path):
    return subprocess.check_output(['gh', 'api', 'repos/{owner}/{repo}/' + path])


def collect(get, logs):
    prs = {}
    for p in pages(get, 'pulls?state=all&base=main&sort=updated&direction=desc'):
        if p['updated_at'] < START:
            break
        if p['number'] != 287:
            prs[p['number']] = p

    records = []
    seen = set()
    for run in pages(get, 'actions/workflows/checkout-review.yml/runs?event=pull_request', 'workflow_runs'):
        if run['created_at'] <= START:
            break
        if run['id'] in seen:
            continue
        seen.add(run['id'])
        linked = run['pull_requests']
        if linked:
            numbers = [p['number'] for p in linked if p['base']['ref'] == 'main']
        else:
            # Old heads can lose their PR links after a push. Never guess across forks.
            repo = (run.get('head_repository') or {}).get('id')
            numbers = [
                n for n, p in prs.items()
                if repo and repo == (p['head'].get('repo') or {}).get('id')
                and p['head']['ref'] == run['head_branch']
                and p['created_at'] <= run['created_at']
                and (not p.get('closed_at') or run['created_at'] <= p['closed_at'])
            ]
        if not numbers and linked:
            continue
        if len(numbers) != 1 or numbers[0] not in prs:
            raise ValueError(f"PRを一意に特定できません。run {run['id']}")
        n = numbers[0]
        prs[n].setdefault('first_run', run['created_at'])
        prs[n]['first_run'] = min(prs[n]['first_run'], run['created_at'])
        records.append((n, run))

    eligible = sorted((p.get('first_run') if p['created_at'] <= START else p['created_at'], n)
                      for n, p in prs.items() if p['created_at'] > START or 'first_run' in p)
    window = {n for _, n in eligible[-10:]}
    history = []
    for n, run in records:
        if n not in window:
            continue
        for attempt in range(1, run['run_attempt'] + 1):
            path = f"actions/runs/{run['id']}/attempts/{attempt}"
            item = run if attempt == run['run_attempt'] else get(path)
            status, times = '未観測', None
            if item['status'] == 'completed':
                jobs = list(pages(get, path + '/jobs', 'jobs'))
                status, times = measure(item, jobs)
                # A failed job alone does not distinguish an infrastructure error.
                if times and item['conclusion'] == 'failure' and len(jobs) == 1:
                    try:
                        data = logs(f"actions/jobs/{jobs[0]['id']}/logs")
                    except subprocess.CalledProcessError:
                        # gh can reject terminal escapes. Keep this attempt unobserved.
                        status = 'ログ未取得'
                    else:
                        if b'M40.1 verdict fail' in data:
                            status = '失敗'
            else:
                status = '実行中'
            history.append(dict(number=n, id=run['id'], attempt=attempt, sha=run['head_sha'],
                                status=status, time=run['created_at'], seconds=times))
    return assess([prs[n] for n in window], history)


if __name__ == '__main__':
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as summary:
        try:
            report = summarize(collect(lambda path: json.loads(api(path)), api))
            print(report, file=summary)
            print(report)
        except Exception:
            print('## #259 集計不能・必須化保留　APIと履歴を確認してください。', file=summary)
            raise
