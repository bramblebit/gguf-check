import type { FileResult } from '../analysis/analyze';
import type { CheckResult, Level } from '../analysis/types';
import { exportPlan, warnReasons } from '../analysis/export';
import { humanBytes } from '../analysis/trailing';
import { t } from '../i18n';
import { download, h } from './dom';
import { renderDiff, renderTemplate } from './template-view';

export function levelBadge(level: Level): HTMLElement {
  return h(
    'span',
    { class: `badge badge-${level}` },
    h('span', { 'aria-hidden': 'true' }, t(`level.symbol.${level}`)),
    ' ',
    t(`level.${level}`),
  );
}

function checkRow(titleKey: string, c: CheckResult): HTMLElement {
  const summary = h(
    'summary',
    {},
    levelBadge(c.level),
    h('span', { class: 'check-title' }, t(titleKey)),
    h('span', { class: 'check-text' }, t(c.code, c.params)),
  );
  const det = h('details', { class: `check check-${c.level}` }, summary);
  const body = h('div', { class: 'check-body' });
  if (c.details.length === 0)
    body.append(h('p', { class: 'muted' }, t(c.code, c.params)));
  else {
    const ul = h('ul');
    for (const d of c.details) ul.append(h('li', {}, t(d.code, d.params)));
    body.append(ul);
  }
  det.append(body);
  if (c.level === 'suspicious' || c.level === 'review') det.open = true;
  return det;
}

function templateSection(r: FileResult): HTMLElement {
  const wrap = h(
    'details',
    { class: 'section' },
    h('summary', {}, t('template.open'), ` (${r.templates.length})`),
  );
  const hint = h('p', { class: 'muted' }, t('template.hint'));
  wrap.append(hint);
  const tabs = h('div', {
    class: 'tabs',
    role: 'tablist',
    'aria-label': t('template.tabs'),
  });
  const panel = h('div', { class: 'tabpanel', role: 'tabpanel' });
  const buttons: HTMLButtonElement[] = [];
  const show = (i: number) => {
    const tpl = r.templates[i];
    if (!tpl) return;
    buttons.forEach((b, j) => b.setAttribute('aria-selected', String(i === j)));
    const children: Node[] = [
      h(
        'p',
        { class: 'meta' },
        `${t('template.copyKey')}: `,
        h('code', {}, tpl.label),
        ' · ',
        tpl.clean ? t('template.clean') : t('template.notClean'),
        ' · ',
        tpl.findings.length
          ? t('template.hits', { count: tpl.findings.length })
          : t('template.noHits'),
      ),
      ...(tpl.tooLong
        ? [
            h(
              'p',
              { class: 'warn' },
              t('template.tooLong', { ratio: tpl.tooLong.ratio }),
            ),
          ]
        : []),
      renderTemplate(tpl.text, tpl.findings),
    ];
    panel.replaceChildren(...children);
  };
  r.templates.forEach((tpl, i) => {
    const b = h(
      'button',
      {
        type: 'button',
        role: 'tab',
        class: `tab tab-${tpl.level}`,
        onclick: () => show(i),
      },
      tpl.label,
    );
    buttons.push(b);
    tabs.append(b);
  });
  if (r.templates.length > 1) wrap.append(tabs);
  wrap.append(panel);
  let rendered = false;
  wrap.addEventListener('toggle', () => {
    if (wrap.open && !rendered) {
      rendered = true;
      show(0);
    }
  });
  return wrap;
}

function diffSection(r: FileResult): HTMLElement | null {
  if (r.diffs.length === 0) return null;
  const wrap = h(
    'details',
    { class: 'section' },
    h('summary', {}, t('diff.open')),
  );
  let rendered = false;
  wrap.addEventListener('toggle', () => {
    if (!wrap.open || rendered) return;
    rendered = true;
    for (const d of r.diffs) {
      wrap.append(
        h('h4', {}, d.label),
        h('p', { class: 'muted' }, t('diff.against', { name: d.against })),
        renderDiff(d.ops),
      );
    }
  });
  return wrap;
}

/** Roter Warnkasten statt Export, wenn die Datei selbst rot ist (kein Download-Knopf). */
function warnBox(r: FileResult): HTMLElement {
  return h(
    'div',
    { class: 'section warn-box', role: 'alert' },
    h(
      'h3',
      {},
      h('span', { 'aria-hidden': 'true' }, t('level.symbol.suspicious')),
      ' ',
      t('warn.heading'),
    ),
    ...warnReasons(r).map((w) => h('p', {}, t(w.code, w.params))),
    h('p', {}, t('warn.body')),
    h('p', {}, t('warn.remove')),
    h('p', {}, h('a', { href: '#/help' }, t('warn.helpLink'))),
  );
}

function exportSection(r: FileResult): HTMLElement | null {
  const plan = exportPlan(r);
  if (plan === 'warn') return warnBox(r);
  const ex = r.exports;
  if (!ex || plan === 'none') return null;
  const box = h(
    'div',
    { class: 'section export' },
    h('h3', {}, t('export.heading')),
    ...(plan === 'export-suspicious'
      ? [h('p', { class: 'warn' }, t('export.suspiciousHint'))]
      : []),
    h('p', {}, t('export.intro', { family: ex.exportLabel })),
  );
  const row = h('div', { class: 'btn-row' });
  if (ex.modelfile) {
    const m = ex.modelfile;
    row.append(
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: () => download(m.filename, m.content),
        },
        t('export.modelfile'),
      ),
    );
  }
  row.append(
    h(
      'button',
      {
        type: 'button',
        class: 'btn',
        onclick: () => download(ex.jinja.filename, ex.jinja.content),
      },
      t('export.jinja'),
    ),
  );
  box.append(row);
  if (ex.modelfile)
    box.append(h('p', { class: 'muted' }, t('export.modelfile.help')));
  else box.append(h('p', { class: 'muted' }, t('export.noOllama')));
  box.append(
    h(
      'p',
      { class: 'muted' },
      t('export.jinja.help', { file: ex.jinja.filename }),
    ),
    h('p', { class: 'muted' }, t('export.lmstudio')),
  );
  return box;
}

/** Karte, die sich zuerst im Fortschrittszustand befindet und per `update()` ihr Ergebnis bekommt. */
export function createCard(file: { name: string; size: number }): {
  el: HTMLElement;
  progress(stage: string): void;
  done(r: FileResult): void;
  fail(msg: string): void;
} {
  const el = h('article', { class: 'card card-pending', 'aria-busy': 'true' });
  const head = h(
    'header',
    { class: 'card-head' },
    h('h3', { class: 'file-name' }, file.name),
    h('span', { class: 'muted' }, humanBytes(file.size)),
  );
  const status = h(
    'div',
    { class: 'status', role: 'status' },
    h('progress', { 'aria-label': t('card.progress') }),
    ' ',
    h('span', {}, t('card.progress')),
  );
  el.append(head, status);
  return {
    el,
    progress(stage) {
      status
        .querySelector('span')
        ?.replaceChildren(t(`card.progress.${stage}`));
    },
    fail(msg) {
      el.className = 'card card-error';
      el.removeAttribute('aria-busy');
      status.replaceChildren(
        levelBadge('error'),
        ' ',
        t('card.failure', { message: msg }),
      );
    },
    done(r) {
      el.className = `card card-${r.level}`;
      el.removeAttribute('aria-busy');
      head.replaceChildren(
        h('h3', { class: 'file-name' }, r.name),
        levelBadge(r.level),
      );
      const facts = h('dl', { class: 'facts' });
      const add = (k: string, v: string | undefined) => {
        if (v === undefined || v === '') return;
        facts.append(h('div', {}, h('dt', {}, k), h('dd', {}, v)));
      };
      add(t('card.size'), humanBytes(r.size));
      if (r.kind === 'template-file')
        add(t('card.type'), t('card.kind.template-file'));
      if (r.info) {
        add(t('card.architecture'), r.info.architecture || t('card.unknown'));
        add(t('card.family'), r.info.family ?? t('card.unknown'));
        add(t('card.tensors'), r.info.tensorCount?.toString());
        add(t('card.version'), r.info.version?.toString());
      }
      const checks = h('div', { class: 'checks' });
      if (r.message)
        checks.append(
          h(
            'p',
            { class: `msg msg-${r.message.level}` },
            levelBadge(r.message.level),
            ' ',
            t(r.message.code, r.message.params),
          ),
        );
      const c = r.checks;
      if (c.trailing)
        checks.append(checkRow('check.trailing.title', c.trailing));
      if (c.keys) checks.append(checkRow('check.keys.title', c.keys));
      if (c.patterns)
        checks.append(checkRow('check.patterns.title', c.patterns));
      if (c.reference)
        checks.append(checkRow('check.reference.title', c.reference));
      status.remove();
      el.append(facts, checks);
      if (r.templates.length) el.append(templateSection(r));
      const d = diffSection(r);
      if (d) el.append(d);
      const e = exportSection(r);
      if (e) el.append(e);
    },
  };
}
