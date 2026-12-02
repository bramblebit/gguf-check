import { t } from '../i18n';
import { createCard } from './card';
import { collectFiles } from './files';
import { h } from './dom';
import {
  aboutPage,
  GITHUB_URL,
  helpPage,
  IMPRINT_URL,
  PRIVACY_URL,
  TOOLS_URL,
} from './pages';
import { Runner } from './runner';

type Route = 'check' | 'help' | 'about';

function currentRoute(): Route {
  const r = location.hash.replace(/^#\/?/, '');
  return r === 'help' || r === 'about' ? r : 'check';
}

function checkPage(runner: Runner): HTMLElement {
  const results = h('div', { class: 'results', 'aria-live': 'polite' });
  const emptyNote = h('p', { class: 'muted' }, t('results.empty'));
  const input = h('input', {
    type: 'file',
    multiple: true,
    class: 'visually-hidden',
    id: 'file-input',
    tabindex: '-1',
  });

  const handle = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    emptyNote.remove();
    for (const file of list) {
      const card = createCard(file);
      results.prepend(card.el);
      runner
        .run(file, (stage) => card.progress(stage))
        .then((r) => card.done(r))
        .catch((e: Error) => card.fail(e.message));
    }
  };

  const drop = h(
    'div',
    { class: 'drop', role: 'group', 'aria-label': t('drop.zone') },
    h('p', { class: 'drop-title' }, t('drop.title')),
    h('p', { class: 'muted' }, t('drop.hint')),
    h(
      'label',
      { class: 'btn btn-primary', for: 'file-input', tabindex: '0' },
      t('drop.choose'),
    ),
    h('p', { class: 'muted small' }, t('drop.note'), ' ', t('drop.folderNote')),
  );
  const label = drop.querySelector('label') as HTMLLabelElement;
  label.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });
  input.addEventListener('change', () => {
    if (input.files) handle(input.files);
    input.value = '';
  });
  for (const ev of ['dragenter', 'dragover']) {
    document.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add('drop-active');
    });
  }
  for (const ev of ['dragleave', 'drop']) {
    document.addEventListener(ev, (e) => {
      e.preventDefault();
      if (ev === 'drop' || (e as DragEvent).relatedTarget === null)
        drop.classList.remove('drop-active');
    });
  }
  document.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    if (!dt || dt.files.length === 0) return;
    if (currentRoute() !== 'check') location.hash = '#/check';
    // Die Einträge müssen synchron gelesen werden, bevor das Ereignis endet.
    void collectFiles(dt).then(handle);
  });

  return h(
    'div',
    { class: 'page' },
    h('h1', {}, t('app.title')),
    h('p', { class: 'lead' }, t('app.subtitle')),
    drop,
    input,
    h('p', { class: 'muted small' }, t('level.note')),
    h('h2', {}, t('results.heading')),
    emptyNote,
    results,
  );
}

export function mountApp(root: HTMLElement): void {
  document.title = `${t('app.title')}`;
  const runner = new Runner();
  const main = h('main', { id: 'main', tabindex: '-1' });
  const links: Record<Route, HTMLAnchorElement> = {
    check: h('a', { href: '#/check' }, t('nav.check')),
    help: h('a', { href: '#/help' }, t('nav.help')),
    about: h('a', { href: '#/about' }, t('nav.about')),
  };
  const nav = h(
    'nav',
    { 'aria-label': t('nav.label') },
    h('span', { class: 'brand' }, t('app.title')),
    links.check,
    links.help,
    links.about,
    h('a', { href: GITHUB_URL, rel: 'noopener noreferrer' }, t('nav.github')),
  );
  root.append(
    h('a', { class: 'skip', href: '#main' }, t('nav.skip')),
    h('header', {}, nav),
    main,
    h(
      'footer',
      {},
      h('p', {}, t('footer.note')),
      h(
        'p',
        { class: 'footer-links' },
        h(
          'a',
          { href: IMPRINT_URL, rel: 'noopener noreferrer' },
          t('footer.imprint'),
        ),
        ' · ',
        h(
          'a',
          { href: PRIVACY_URL, rel: 'noopener noreferrer' },
          t('footer.privacy'),
        ),
        ' · ',
        h(
          'a',
          { href: TOOLS_URL, rel: 'noopener noreferrer' },
          t('footer.tools'),
        ),
      ),
    ),
  );

  // Die Prüfseite bleibt erhalten (laufende Prüfungen und Ergebnisse), die anderen Seiten werden bei Bedarf gebaut.
  const check = checkPage(runner);
  const render = () => {
    const route = currentRoute();
    for (const [r, a] of Object.entries(links)) {
      if (r === route) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    main.replaceChildren(
      route === 'help' ? helpPage() : route === 'about' ? aboutPage() : check,
    );
  };
  window.addEventListener('hashchange', render);
  render();
}
