(function () {
    'use strict';

    var SESSION_KEY = 'jdb-playground-session';
    var SAMPLE_USERS = [
        { firstName: 'Ada', lastName: 'Lovelace', role: 'admin', age: 36 },
        { firstName: 'Alan', lastName: 'Turing', role: 'user', age: 41 },
        { firstName: 'Grace', lastName: 'Hopper', role: 'admin', age: 85 },
        { firstName: 'Linus', lastName: 'Torvalds', role: 'user', age: 28 }
    ];
    var EXAMPLES = [
        ['select', 'select -* -users'],
        ['where', 'select -* -users -where(role~admin) -orderBy(age)'],
        ['v2 syntax', 'select --fields=firstName,age --table=users --limit=2'],
        ['insert', 'insert -[{"firstName":"Margaret","lastName":"Hamilton","role":"user","age":33}] -users'],
        ['update', 'update -users -{"role":"admin"} -age>40'],
        ['delete', 'delete -users -firstName=Linus'],
        ['create', 'create -orders -[{"id":{"type":"INT","AUTO_INCREMENT":true},"item":{"type":"VARCHAR"},"qty":{"type":"INT"}}]'],
        ['help', 'help']
    ];

    var db = null;
    var history = [];
    var historyIndex = -1;
    var $ = function (id) { return document.getElementById(id); };

    function el(tag, props, children) {
        var node = document.createElement(tag);
        Object.keys(props || {}).forEach(function (key) {
            if (key === 'text') node.textContent = props[key];
            else if (key === 'onclick') node.addEventListener('click', props[key]);
            else node.setAttribute(key, props[key]);
        });
        (children || []).forEach(function (child) { node.appendChild(child); });
        return node;
    }

    function setStatus(text, ok) {
        $('status').textContent = text;
        $('status').className = 'pg-status ' + (ok ? 'ok' : 'err');
    }

    function showJson(value, isError) {
        $('result').replaceChildren(el('pre', { class: isError ? 'err' : '', text: JSON.stringify(value, null, 2) }));
    }

    function showRows(rows) {
        if (!rows.length) {
            $('result').replaceChildren(el('p', { class: 'pg-muted', text: 'No rows matched.' }));
            return;
        }
        var columns = [];
        rows.forEach(function (row) {
            Object.keys(row).forEach(function (key) { if (columns.indexOf(key) < 0) columns.push(key); });
        });
        // _id last: it is the internal ref, rarely what you are looking for
        columns.sort(function (a, b) { return (a === '_id') - (b === '_id'); });
        var head = el('tr', {}, columns.map(function (c) { return el('th', { text: c }); }));
        var body = rows.map(function (row) {
            return el('tr', {}, columns.map(function (c) {
                var value = row[c];
                var text = value === undefined ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
                return el('td', { class: c === '_id' ? 'pg-id' : '', text: text });
            }));
        });
        $('result').replaceChildren(el('table', {}, [el('thead', {}, [head]), el('tbody', {}, body)]));
    }

    function addHistory(query, ok) {
        history = history.filter(function (h) { return h.query !== query; });
        history.unshift({ query: query, ok: ok });
        history = history.slice(0, 30);
        historyIndex = -1;
        $('history-card').hidden = false;
        $('history').replaceChildren.apply($('history'), history.map(function (h) {
            return el('li', {}, [
                el('span', { class: 'dot' + (h.ok ? '' : ' err') }),
                el('button', { type: 'button', text: h.query, title: h.query, onclick: function () { setQuery(h.query); } })
            ]);
        }));
    }

    function setQuery(query) {
        $('query').value = query;
        $('query').focus();
    }

    function run(query) {
        query = (query || $('query').value).trim();
        if (!query || !db) return Promise.resolve();
        var started = performance.now();
        setStatus('Running…', true);
        return db.jQl(query).then(function (res) {
            var ms = (performance.now() - started).toFixed(1);
            if (res && typeof res.getResult === 'function') {
                var rows = res.getResult() || [];
                showRows(rows);
                setStatus(rows.length + ' row(s) · ' + ms + ' ms', true);
            } else {
                showJson(res);
                var message = res && (res.message || (res.result && res.result.message));
                setStatus((typeof message === 'string' ? message : 'Done') + ' · ' + ms + ' ms', true);
            }
            addHistory(query, true);
            return refreshTables();
        }, function (err) {
            showJson(err, true);
            setStatus((err && err.message) || 'Query failed', false);
            addHistory(query, false);
        });
    }

    function countRows(name) {
        return db.jQl('select -* -' + name).then(function (res) {
            return (res.getResult() || []).length;
        }, function () { return '?'; });
    }

    function refreshTables() {
        var tables = db.info() || [];
        $('no-tables').hidden = tables.length > 0;
        return Promise.all(tables.map(function (t) { return countRows(t.name); })).then(function (counts) {
            $('tables').replaceChildren.apply($('tables'), tables.map(function (t, i) {
                var columns = Object.keys((t.columns && t.columns[0]) || {});
                return el('li', {}, [
                    el('button', { type: 'button', class: 'pg-table-name', text: t.name, title: 'Browse rows', onclick: function () { setQuery('select -* -' + t.name); run(); } }),
                    el('p', { class: 'pg-table-meta', text: counts[i] + ' row(s) · ' + columns.length + ' column(s)' + (t.primaryKey ? ' · key ' + t.primaryKey : '') }),
                    el('div', { class: 'pg-table-actions' }, [
                        el('button', { type: 'button', class: 'pg-btn pg-btn-sm', text: 'Export', onclick: function () { db.export(t.name, 'json').initialize(); } }),
                        el('button', { type: 'button', class: 'pg-btn pg-btn-sm pg-btn-danger', text: 'Truncate', onclick: function () {
                            if (confirm('Remove every row from ' + t.name + '?')) run('truncate -' + t.name + ' -yes');
                        } }),
                        el('button', { type: 'button', class: 'pg-btn pg-btn-sm pg-btn-danger', text: 'Drop', onclick: function () {
                            if (confirm('Drop the table ' + t.name + '?')) run('drop -t -' + t.name + ' -yes');
                        } })
                    ])
                ]);
            }));
        });
    }

    function openDatabase(config) {
        $('open-error').hidden = true;
        var created = false;
        jdb(config.name, Number(config.version)).open({ storage: config.storage })
            .onCreate(function (e, next) {
                created = true;
                if (config.seed) {
                    e.result.createTbl('users', [{
                        id: { type: 'INT', AUTO_INCREMENT: true },
                        firstName: { type: 'VARCHAR' },
                        lastName: { type: 'VARCHAR' },
                        role: { type: 'VARCHAR' },
                        age: { type: 'INT' }
                    }]);
                }
                next();
            })
            .onSuccess(function (e) {
                db = e.result;
                window.db = db;
                sessionStorage.setItem(SESSION_KEY, JSON.stringify(config));
                $('session-label').textContent = db.name + ' · v' + db.version + ' · ' + config.storage;
                $('session').hidden = false;
                $('open-view').hidden = true;
                $('work-view').hidden = false;
                var seeded = (created && config.seed) ? db.jQl('insert -' + JSON.stringify(SAMPLE_USERS) + ' -users') : Promise.resolve();
                seeded.then(refreshTables).then(function () {
                    if (!$('query').value) setQuery(EXAMPLES[0][1]);
                });
            })
            .onError(function (e) {
                $('open-error').textContent = (e && e.message) || 'Could not open the database.';
                $('open-error').hidden = false;
            });
    }

    function disconnect() {
        if (db) db.close();
        db = null;
        window.db = undefined;
        sessionStorage.removeItem(SESSION_KEY);
        $('session').hidden = true;
        $('work-view').hidden = true;
        $('open-view').hidden = false;
        $('result').replaceChildren(el('p', { class: 'pg-muted', text: 'Run a query to see its result.' }));
        $('status').textContent = '';
    }

    $('open-form').addEventListener('submit', function (event) {
        event.preventDefault();
        var form = event.target;
        openDatabase({
            name: form.name.value.trim(),
            version: form.version.value,
            storage: form.storage.value,
            seed: form.seed.checked
        });
    });

    $('disconnect').addEventListener('click', disconnect);
    $('refresh').addEventListener('click', refreshTables);
    $('run').addEventListener('click', function () { run(); });

    $('query').addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            run();
        } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && history.length && !this.value.includes('\n')) {
            event.preventDefault();
            historyIndex = event.key === 'ArrowUp' ? Math.min(historyIndex + 1, history.length - 1) : Math.max(historyIndex - 1, -1);
            this.value = historyIndex < 0 ? '' : history[historyIndex].query;
        }
    });

    EXAMPLES.forEach(function (example) {
        $('examples').appendChild(el('button', { type: 'button', class: 'pg-chip', text: example[0], title: example[1], onclick: function () { setQuery(example[1]); } }));
    });

    // reopen the last database after a reload; memory storage has nothing left to reopen
    var saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (saved && saved.storage !== 'memory') openDatabase(saved);
})();
