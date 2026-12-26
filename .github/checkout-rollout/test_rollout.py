import subprocess
import unittest
from rollout import collect, STEPS, assess, summarize, measure, pages

def pr(n):
    return dict(number=n, created_at=f'2026-12-27T01:{n:02}:00Z', head=dict(sha=str(n)))

def run(n, status='成功', attempt=1, **kw):
    return dict(number=n, sha=str(n), id=n, attempt=attempt, status=status,
                time=pr(n)['created_at'], seconds=[2, 20, 5, 40]) | kw

class Test(unittest.TestCase):
    def setUp(self):
        self.prs = [pr(i) for i in range(1, 11)]
        self.runs = [run(i) for i in range(1, 11)]

    def check(self, expected=False):
        result = assess(self.prs, self.runs)
        self.assertEqual(result['ready'], expected)
        return summarize(result)

    def test_ready(self):
        self.runs.reverse()
        self.assertIn('必須化を提案可', self.check(True))

    def test_retry_is_not_another_pr(self):
        self.prs.pop()
        self.runs[-1] = run(9, attempt=2)
        self.assertIn('9/10', self.check())

    def test_flip_preserves_first(self):
        self.runs[0] = run(1, '失敗')
        self.runs.append(run(1, attempt=2))
        report = self.check()
        for word in ('失敗', '反転', '再実行'):
            self.assertIn(word, report)

    def test_missing_run(self):
        self.runs.pop(4)
        self.assertIn('未観測', self.check())

    def test_head_advanced(self):
        self.prs[0]['head']['sha'] = 'new'
        self.assertIn('最終SHA', self.check())

    def test_new_commit_fix(self):
        self.runs.append(run(1, '失敗', sha='old', id=0))
        self.assertIn('失敗', self.check(True))

    def test_incomplete_then_fixed(self):
        self.runs.append(run(1, '未観測', sha='old', id=0))
        self.check()

    def test_window(self):
        self.prs.append(pr(11))
        self.runs.append(run(11))
        self.runs[0] = run(1, '失敗')
        self.check(True)
        self.runs[1] = run(2, '失敗')
        self.check()

    def test_missing_first(self):
        self.runs[0] = run(1, attempt=2)
        self.check()

    def test_steps(self):
        job = dict(name='compare', conclusion='success', steps=[])
        self.assertEqual(measure({'conclusion':'success'}, [job])[0], '未観測')

    def test_pagination(self):
        calls = []
        def get(url):
            calls.append(url)
            return [1]*100 if len(calls)==1 else [2]
        self.assertEqual(list(pages(get, 'pulls?state=all'))[-1], 2)
        self.assertIn('&page=2', calls[-1])

    def test_attempt_api(self):
        # One real PR, one failed attempt followed by a successful retry.
        date = '2026-12-27T01:00:'
        item = dict(id=100, created_at=date+'00Z', status='completed', run_attempt=2,
                    head_sha='1', run_started_at=date+'00Z', conclusion='success',
                    pull_requests=[dict(number=1, base={'ref': 'main'})])
        job = dict(id=10, name='compare', conclusion='success', started_at=date+'02Z',
                   completed_at=date+'42Z', steps=[
                       dict(name=name, conclusion='success', started_at=date+start+'Z',
                            completed_at=date+end+'Z')
                       for name, start, end in zip(STEPS, ['03','23','26'], ['23','26','28'])])

        def get(path):
            if path.startswith('pulls?'):
                return [pr(1) | dict(updated_at=date+'59Z'),
                        pr(2) | dict(updated_at=date+'59Z', created_at='2026-12-25T00:00:00Z')]
            if path.startswith('actions/workflows/'):
                return {'workflow_runs': [item]}
            if path.endswith('attempts/1'):
                return item | dict(conclusion='failure', run_attempt=1)
            if 'attempts/1/jobs?' in path:
                return {'jobs': [job | dict(conclusion='failure', steps=job['steps'][:2] + [job['steps'][2] | dict(conclusion='failure')])]}
            if 'attempts/2/jobs?' in path:
                return {'jobs': [job]}
            self.fail(path)

        result = collect(get, lambda _: b'M40.1 verdict fail')
        self.assertEqual(len(result['rows']), 1)
        self.assertIn('反転', summarize(result))
        self.assertEqual(result['rows'][0][2][1]['seconds'], [2, 20, 5, 40])
        self.assertIn('未観測', summarize(collect(get, lambda _: b'M40.1 verdict unknown')))

        def unavailable(_):
            raise subprocess.CalledProcessError(1, 'gh')

        report = summarize(collect(get, unavailable))
        self.assertIn('ログ未取得', report)
        self.assertIn('必須未観測', report)

        # A revision pin failure never ran the comparison. No log can make it pass.
        job['steps'][0]['conclusion'] = 'skipped'
        report = summarize(collect(get, lambda _: self.fail('unexpected log request')))
        self.assertIn('必須未観測', report)

    def test_superseded_sha_without_links(self):
        p = pr(1)
        p['updated_at'] = p['created_at']
        p['head'].update(ref='feature', repo={'id': 22})
        run_data = dict(id=1, created_at=p['created_at'], head_sha='older',
                        head_branch='feature', head_repository={'id': 22},
                        run_attempt=1, status='in_progress', pull_requests=[])
        def get(path):
            return [p] if path.startswith('pulls?') else {'workflow_runs': [run_data]}
        self.assertIn('older', summarize(collect(get, None)))
        run_data['head_repository']['id'] = 23
        with self.assertRaises(ValueError):
            collect(get, None)
