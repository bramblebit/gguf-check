import { t } from '../i18n';
import { h } from './dom';

export const IMPRINT_URL = 'https://bramblebit.github.io/impressum.html';
export const PRIVACY_URL = 'https://bramblebit.github.io/datenschutz.html';
export const TOOLS_URL = 'https://bramblebit.github.io/';
export const GITHUB_URL = 'https://github.com/bramblebit/gguf-check';

function section(
  headingKey: string,
  ...content: (Node | string)[]
): HTMLElement {
  return h('section', {}, h('h2', {}, t(headingKey)), ...content);
}
const p = (key: string) => h('p', {}, t(key));
const list = (keys: string[]) =>
  h('ul', {}, ...keys.map((k) => h('li', {}, t(k))));

/** Absatz mit Text und anschließendem Link auf eine externe Seite. */
function linkPara(textKey: string, url: string, linkKey: string): HTMLElement {
  return h(
    'p',
    {},
    `${t(textKey)} `,
    h('a', { href: url, rel: 'noopener noreferrer' }, t(linkKey)),
  );
}

export function helpPage(): HTMLElement {
  return h(
    'div',
    { class: 'page' },
    h('h1', {}, t('help.title')),
    p('help.intro'),
    section(
      'help.ollama.heading',
      list(['help.ollama.mac', 'help.ollama.win', 'help.ollama.service']),
      p('help.ollama.find'),
      p('help.ollama.blobs'),
      p('help.ollama.template'),
      p('help.ollama.mlx'),
    ),
    section('help.lmstudio.heading', p('help.lmstudio.body')),
    section('help.llamacpp.heading', p('help.llamacpp.body')),
    section('help.mac.heading', p('help.mac.body')),
    section('help.split.heading', p('help.split.body')),
  );
}

export function aboutPage(): HTMLElement {
  return h(
    'div',
    { class: 'page' },
    h('h1', {}, t('about.title')),
    section(
      'about.privacy.heading',
      p('about.privacy.body'),
      linkPara(
        'about.privacy.hosting',
        PRIVACY_URL,
        'about.privacy.hostingLink',
      ),
      h(
        'p',
        {},
        h(
          'a',
          { href: GITHUB_URL, rel: 'noopener noreferrer' },
          t('about.privacy.source'),
        ),
      ),
    ),
    section('about.noguarantee.heading', p('about.noguarantee.body')),
    section(
      'about.cant.heading',
      list(['about.cant.1', 'about.cant.2', 'about.cant.3']),
    ),
    section(
      'about.advice.heading',
      list([
        'about.advice.1',
        'about.advice.2',
        'about.advice.3',
        'about.advice.4',
      ]),
    ),
    section(
      'about.imprint.heading',
      linkPara('about.imprint.body', IMPRINT_URL, 'about.imprint.link'),
    ),
  );
}
