// Conference deadlines page: renders window.DEADLINES (built from the
// spreadsheet by tools/build_deadlines.py) with live days-left counts.
(function () {
    const data = window.DEADLINES;
    const body = document.getElementById('dl-body');
    if (!data || !body) return;

    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const SOON_DAYS = 45; // same threshold as the spreadsheet's red highlight
    const DAY_MS = 86400000;
    const NO_ABSTRACT_TIP = 'Direct paper submission: no separate abstract deadline';
    const ESTIMATED_TIP = "Estimated from the previous edition's dates; the official call is not out yet";
    const openRows = new Set();

    function parseDate(value) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
        return match ? new Date(+match[1], +match[2] - 1, +match[3]) : null;
    }

    function formatDate(date) {
        return `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    }

    function startOfToday() {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }

    // Same rule as the spreadsheet: count to the abstract deadline, or to the
    // paper deadline when the abstract has no date. null means TBA.
    function daysLeft(row, today) {
        const first = parseDate(row.abstract) || parseDate(row.paper);
        return first ? Math.round((first - today) / DAY_MS) : null;
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function dateCell(label, value, tip) {
        const td = el('td');
        const date = parseDate(value);
        const text = date ? formatDate(date) : (value || '—');
        td.dataset.label = label;
        if (!date) td.classList.add('is-text');
        if (tip) {
            // Greyed date with a hover/focus tooltip explaining it.
            const span = el('span', 'dl-tip', text);
            span.dataset.tip = tip;
            span.tabIndex = 0;
            span.append(el('span', 'visually-hidden', ` (${tip})`));
            td.append(span);
        } else {
            td.textContent = text;
        }
        return td;
    }

    function websiteCell(url) {
        const td = el('td', 'c-website');
        td.dataset.label = 'Website';
        if (!url) return td;
        let host = url;
        try {
            host = new URL(url).hostname.replace(/^www\./, '');
        } catch (e) { /* show the raw value */ }
        const link = el('a', null, host);
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.title = url;
        td.append(link);
        return td;
    }

    function daysCell(days) {
        const td = el('td', 'c-days');
        const pill = el('span', 'days');
        td.dataset.label = 'Days left';
        if (days === null) {
            pill.textContent = 'TBA';
            pill.classList.add('is-muted');
        } else if (days < 0) {
            pill.textContent = 'Passed';
            pill.classList.add('is-muted');
        } else if (days === 0) {
            pill.textContent = 'Today';
            pill.classList.add('is-soon');
        } else {
            pill.append(el('strong', null, String(days)), ` ${days === 1 ? 'day' : 'days'}`);
            if (days <= SOON_DAYS) pill.classList.add('is-soon');
        }
        td.append(pill);
        return td;
    }

    function detailRow(row, id) {
        const tr = el('tr', 'dl-detail');
        const td = el('td');
        const list = el('dl', 'dl-detail-list');
        tr.id = id;
        td.colSpan = 6;
        if (row.notes && row.notes.length) {
            const notes = el('dd');
            const bullets = el('ul', 'dl-notes');
            row.notes.forEach((note) => bullets.append(el('li', null, note)));
            notes.append(bullets);
            list.append(el('dt', null, 'Notes'), notes);
        }
        if (row.status) list.append(el('dt', null, 'Status'), el('dd', null, row.status));
        td.append(list);
        tr.append(td);
        return tr;
    }

    function buildRows(row, index, days) {
        const id = `dl-detail-${index}`;
        const open = openRows.has(index);
        const tr = el('tr', 'dl-row');
        tr.dataset.index = index;
        tr.classList.toggle('is-open', open);
        if (days !== null && days < 0) tr.classList.add('is-passed');

        const venue = el('th', 'c-venue');
        const toggle = el('button', 'dl-toggle');
        venue.scope = 'row';
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-controls', id);
        const label = el('span', null, row.venue);
        if (row.estimated) {
            const mark = el('span', 'dl-est', '*');
            mark.dataset.tip = ESTIMATED_TIP;
            mark.setAttribute('aria-hidden', 'true');
            label.append(mark, el('span', 'visually-hidden', ' (estimated dates)'));
        }
        if (row.track) label.append(el('span', 'dl-track', row.track));
        toggle.append(el('i', 'fas fa-chevron-right'), label);
        venue.append(toggle);

        tr.append(
            venue,
            dateCell('Abstract', row.abstract, row.noAbstract ? NO_ABSTRACT_TIP : ''),
            dateCell('Paper', row.paper),
            dateCell('Results', row.results),
            websiteCell(row.website),
            daysCell(days)
        );

        const detail = detailRow(row, id);
        detail.hidden = !open;
        return [tr, detail];
    }

    let renderedDay = 0;

    function render() {
        const today = startOfToday();
        const items = data.rows.map((row, index) => ({ row, index, days: daysLeft(row, today) }));
        const isPassed = (item) => item.days !== null && item.days < 0;
        const upcoming = items.filter((item) => !isPassed(item));
        const passed = items.filter(isPassed);

        // Keep the spreadsheet's order, with passed deadlines moved to the end.
        const fragment = document.createDocumentFragment();
        upcoming.concat(passed).forEach((item) => {
            fragment.append(...buildRows(item.row, item.index, item.days));
        });
        body.replaceChildren(fragment);

        const updated = parseDate(data.updated);
        const meta = document.getElementById('dl-meta');
        meta.textContent = updated ? `Updated ${formatDate(updated)}` : '';
        if (data.rows.some((row) => row.estimated)) {
            const key = el('span', 'dl-key');
            key.append(el('span', 'dl-est', '*'), ' estimated from the previous edition');
            meta.append(key);
        }

        renderedDay = today.getTime();
    }

    body.addEventListener('click', (event) => {
        if (event.target.closest('a')) return;
        if (String(window.getSelection())) return; // let people copy text
        const tr = event.target.closest('tr.dl-row');
        if (!tr) return;
        const toggle = tr.querySelector('.dl-toggle');
        const open = toggle.getAttribute('aria-expanded') !== 'true';
        const index = Number(tr.dataset.index);
        toggle.setAttribute('aria-expanded', String(open));
        tr.classList.toggle('is-open', open);
        document.getElementById(toggle.getAttribute('aria-controls')).hidden = !open;
        if (open) openRows.add(index); else openRows.delete(index);
    });

    // Recount when the date changes while the page is open.
    function scheduleMidnightRender() {
        const now = new Date();
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        setTimeout(() => {
            render();
            scheduleMidnightRender();
        }, midnight - now + 1000);
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && startOfToday().getTime() !== renderedDay) render();
    });

    // Keep the sticky table header just below the fixed navbar.
    const navbar = document.getElementById('navbar');
    function setNavHeight() {
        document.documentElement.style.setProperty('--nav-h', `${navbar.offsetHeight}px`);
    }
    window.addEventListener('resize', setNavHeight);
    setNavHeight();

    document.getElementById('dl-download').href = data.xlsx;
    render();
    scheduleMidnightRender();
})();
