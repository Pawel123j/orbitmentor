from pathlib import Path
import json
import re
from playwright.sync_api import expect
from browser_support import browser, static_site


REPO = Path(__file__).resolve().parents[1]

def test_onboarding_quest_quiz_persistence():
    with static_site(REPO / 'dist') as url, browser() as b:
        page = b.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        page.get_by_role('button', name='Start my roadmap', exact=True).click()
        page.goto(url + '/quests')
        page.get_by_role('button', name=re.compile('^Complete ')).first.click()
        expect(page.get_by_role('button', name='Quest completed', exact=True)).to_have_count(1)
        page.reload()
        expect(page.get_by_role('button', name='Quest completed', exact=True)).to_have_count(1)
        page.get_by_role('button', name='Take a quiz', exact=True).click()
        for index in range(5):
            page.get_by_role('radio', name=re.compile('^A ')).click()
            page.get_by_role('button', name='Finish quiz' if index == 4 else 'Next question', exact=True).click()
        expect(page.get_by_text(re.compile('^[0-5]/5 correct$'))).to_be_visible()
        page.reload()
        persisted = page.evaluate("JSON.parse(localStorage.getItem('orbitmentor-store')).state")
        assert persisted['onboardingCompleted'] is True
        assert len(persisted['completedQuests']) == 1
        assert len(persisted['quizResults']) == 1
        assert persisted['xp'] > 0
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not errors, errors


def test_corrupt_storage_is_preserved_and_explained():
    with static_site(REPO / 'dist') as url, browser() as b:
        page = b.new_page()
        page.add_init_script("localStorage.setItem('orbitmentor-store', '{invalid');")
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.get_by_role('alert')).to_contain_text('stored copy is unchanged')
        page.get_by_role('button', name='Start my roadmap', exact=True).click()
        assert page.evaluate("localStorage.getItem('orbitmentor-store')") == '{invalid'
        assert not errors, errors


def test_unavailable_storage_shows_unsaved_progress():
    with static_site(REPO / 'dist') as url, browser() as b:
        page = b.new_page()
        page.add_init_script("""
          const original = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            if (key === 'orbitmentor-store') throw new DOMException('Quota exceeded', 'QuotaExceededError');
            return original.call(this, key, value);
          };
        """)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        page.get_by_role('button', name='Start my roadmap', exact=True).click()
        expect(page.get_by_role('alert')).to_contain_text('could not be saved')
        assert page.evaluate("localStorage.getItem('orbitmentor-store')") is None
        assert not errors, errors


def test_versioned_backup_import_is_persistent_and_rejects_unsupported_copy():
    with static_site(REPO / 'dist') as url, browser() as b:
        page = b.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        page.get_by_role('button', name='Start my roadmap', exact=True).click()
        page.goto(url + '/backup')
        page.get_by_role('button', name='Create backup', exact=True).click()
        editor = page.get_by_label('Backup JSON')
        backup = json.loads(editor.input_value())
        assert backup['app'] == 'orbitmentor'
        assert backup['version'] == 1
        backup['state']['xp'] = 321
        editor.fill(json.dumps(backup))
        page.get_by_role('button', name='Replace progress from backup', exact=True).click()
        expect(page.get_by_role('alert')).to_contain_text('Progress restored and saved')
        page.reload()
        stored = page.evaluate("JSON.parse(localStorage.getItem('orbitmentor-store'))")
        assert stored['state']['xp'] == 321

        original = page.evaluate("localStorage.getItem('orbitmentor-store')")
        editor = page.get_by_label('Backup JSON')
        editor.fill(json.dumps({'app': 'orbitmentor', 'version': 99, 'state': {}}))
        page.get_by_role('button', name='Replace progress from backup', exact=True).click()
        expect(page.get_by_role('alert')).to_contain_text('current progress is unchanged')
        assert page.evaluate("localStorage.getItem('orbitmentor-store')") == original
        assert not errors, errors


def test_selection_state_reaches_assistive_tech():
    with static_site(REPO / 'dist') as url, browser() as b:
        page = b.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)

        defaults = {'Career goal': 'Frontend Developer', 'Current level': 'Beginner', 'Daily focus time': '30 min'}
        for group_name, selected_name in defaults.items():
            group = page.get_by_role('radiogroup', name=group_name, exact=True)
            expect(group.get_by_role('radio', checked=True)).to_have_count(1)
            expect(group.get_by_role('radio', checked=True)).to_have_accessible_name(re.compile('^' + re.escape(selected_name)))
            expect(group.get_by_role('radio', checked=False).first).to_have_attribute('aria-checked', 'false')

        levels = page.get_by_role('radiogroup', name='Current level', exact=True)
        levels.get_by_role('radio', name=re.compile('^Intermediate')).click()
        expect(levels.get_by_role('radio', name=re.compile('^Intermediate'))).to_have_attribute('aria-checked', 'true')
        expect(levels.get_by_role('radio', name=re.compile('^Beginner'))).to_have_attribute('aria-checked', 'false')

        # Keyboard: Space selects the option without scrolling the page.
        times = page.get_by_role('radiogroup', name='Daily focus time', exact=True)
        option = times.get_by_role('radio', name=re.compile('^15 min'))
        option.focus()
        scroll_before = page.evaluate('scrollY')
        page.keyboard.press(' ')
        expect(option).to_have_attribute('aria-checked', 'true')
        assert page.evaluate('scrollY') == scroll_before

        page.get_by_role('button', name='Start my roadmap', exact=True).click()
        page.goto(url + '/quiz')
        answers = page.get_by_role('radiogroup')
        expect(answers.get_by_role('radio', checked=True)).to_have_count(0)
        answers.get_by_role('radio', name=re.compile('^B ')).click()
        expect(answers.get_by_role('radio', checked=True)).to_have_accessible_name(re.compile('^B '))

        page.goto(url + '/roadmap')
        task = page.get_by_role('checkbox').first
        expect(task).to_have_attribute('aria-checked', 'false')
        task.click()
        expect(task).to_have_attribute('aria-checked', 'true')

        page.goto(url + '/portfolio')
        idea = page.locator('[aria-expanded]').first
        expect(idea).to_have_attribute('aria-expanded', 'false')
        idea.click()
        expect(idea).to_have_attribute('aria-expanded', 'true')
        assert not errors, errors
