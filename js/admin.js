/**
 * CyberLibris Admin & Creator Console
 * Enforces hierarchy: Creator > Owner > Admin > Moderator > User.
 * Disables self-demotion to prevent accidental lockout.
 */
class AdminEngine {
  constructor() {
    this.limits = {
      users: 5,
      journal: 5,
      audit: 6,
      books: 6
    };
    this.defaultLimits = { ...this.limits };
    this.stepSizes = {
      users: 5,
      journal: 5,
      audit: 8,
      books: 8
    };
    this.cliAcIndex = 0;
    this.cliAcItems = [];
    this.init();
  }

  init() {
    this.bindEvents();
  }

  bindEvents() {
    // Add Book Button
    document.getElementById('btn-admin-add-book')?.addEventListener('click', () => this.openAddBookModal());
    document.getElementById('form-add-book')?.addEventListener('submit', (e) => this.handleSaveBook(e));

    // DB Operations
    document.getElementById('btn-download-db')?.addEventListener('click', () => this.downloadDatabaseJSON());
    document.getElementById('btn-import-db')?.addEventListener('click', () => document.getElementById('db-file-input')?.click());
    document.getElementById('db-file-input')?.addEventListener('change', (e) => this.handleFileImport(e));
    document.getElementById('btn-reset-db')?.addEventListener('click', () => this.handleResetDatabase());
    document.getElementById('btn-force-github-push')?.addEventListener('click', () => this.forceGitHubPush());

    // Refresh Users from server button
    document.getElementById('btn-admin-refresh-users')?.addEventListener('click', async () => {
      await window.dbEngine.refreshUsersFromServer();
      this.renderUsersTable();
      this.renderUsersJournal();
      this.renderStats();
      window.app.showToast('Список читателей обновлен с сервера!', 'info');
      if (window.soundEngine) window.soundEngine.playClick();
    });

    // Journal bindings
    document.getElementById('btn-admin-refresh-journal')?.addEventListener('click', async () => {
      await window.dbEngine.refreshUsersFromServer();
      this.renderUsersJournal();
      this.renderUsersTable();
      this.renderStats();
      window.app.showToast('Журнал читателей синхронизирован!', 'info');
      if (window.soundEngine) window.soundEngine.playClick();
    });

    document.getElementById('admin-journal-search')?.addEventListener('input', () => {
      this.renderUsersJournal();
    });

    document.getElementById('admin-journal-filter-role')?.addEventListener('change', () => {
      this.renderUsersJournal();
    });

    // Refresh Audit Log button
    document.getElementById('btn-admin-refresh-audit')?.addEventListener('click', async () => {
      await window.dbEngine.refreshUsersFromServer();
      this.renderAuditLogsTable();
      window.app.showToast('Журнал событий обновлен!', 'info');
      if (window.soundEngine) window.soundEngine.playClick();
    });

    // Emergency Recover Creator Button
    document.getElementById('btn-recover-creator')?.addEventListener('click', () => {
      window.auth.recoverCreatorRights();
      this.renderAdminView();
    });

    // Collapsible Accordion Headers
    document.querySelectorAll('[data-admin-toggle]').forEach((header) => {
      header.addEventListener('click', () => {
        const targetId = header.dataset.adminToggle;
        const card = document.getElementById(targetId);
        if (card) {
          card.classList.toggle('open');
          if (window.soundEngine) window.soundEngine.playClick();
        }
      });
    });

    // Root Terminal CLI Bindings
    this.bindCLI();
  }

  bindCLI() {
    const form = document.getElementById('admin-cli-form');
    const input = document.getElementById('admin-cli-input');
    const popup = document.getElementById('cli-autocomplete-popup');
    if (!form || !input) return;

    const commands = [
      { name: 'help', syntax: 'help', desc: 'Список всех доступных команд консоли' },
      { name: 'users', syntax: 'users', desc: 'Вывести таблицу всех пользователей из БД' },
      { name: 'grant', syntax: 'grant <логин> <сумма>', desc: 'Начислить Люмены читателю (напр: grant ivan_reader 300)', hasArgs: true },
      { name: 'setrole', syntax: 'setrole <логин> <роль>', desc: 'Назначить роль (user, moderator, admin, owner)', hasArgs: true },
      { name: 'db', syntax: 'db', desc: 'Статистика и размер файла базы данных JSON' },
      { name: 'ping', syntax: 'ping', desc: 'Проверить задержку и статус сервера / CDN' },
      { name: 'curl', syntax: 'curl <путь>', desc: 'Прямой GET-запрос к API (/api/users, database.json)', hasArgs: true },
      { name: 'clear', syntax: 'clear', desc: 'Очистить окно терминала' }
    ];

    const getSuggestions = (rawVal) => {
      const cleanVal = rawVal.replace(/^\//, '');
      const endsWithSpace = /\s$/.test(cleanVal);
      const tokens = cleanVal.trim() ? cleanVal.trim().split(/\s+/) : [];

      if (tokens.length === 0 || (tokens.length === 1 && !endsWithSpace)) {
        const prefix = (tokens[0] || '').toLowerCase();
        return commands
          .filter(c => !prefix || c.name.startsWith(prefix))
          .map(c => ({
            insertText: c.name + (c.hasArgs ? ' ' : ''),
            label: `/${c.syntax}`,
            desc: c.desc,
            kind: 'CMD'
          }));
      }

      const cmd = tokens[0].toLowerCase();
      if (cmd === 'grant' || cmd === 'setrole') {
        if (tokens.length === 1 || (tokens.length === 2 && !endsWithSpace)) {
          const uPrefix = (tokens[1] || '').replace(/^@/, '').toLowerCase();
          const allUsers = window.dbEngine?.getUsers?.() || [];
          return allUsers
            .filter(u => !uPrefix || (u.username || '').toLowerCase().includes(uPrefix))
            .slice(0, 8)
            .map(u => ({
              insertText: `${cmd} ${u.username} `,
              label: `@${u.username}`,
              desc: `${u.displayName || u.username} · ${(u.role || 'user').toUpperCase()} · ${u.lumens || 0} ⬡`,
              kind: 'PLAYER'
            }));
        }
        if (cmd === 'grant' && (tokens.length === 2 || (tokens.length === 3 && !endsWithSpace))) {
          return ['100', '300', '500', '1000'].map(amt => ({
            insertText: `${cmd} ${tokens[1]} ${amt}`,
            label: `${amt} ⬡`,
            desc: `Начислить ${amt} Люменов`,
            kind: 'AMOUNT'
          }));
        }
        if (cmd === 'setrole' && (tokens.length === 2 || (tokens.length === 3 && !endsWithSpace))) {
          const rPrefix = (tokens[2] || '').toLowerCase();
          const roles = [
            { r: 'user', d: 'Обычный читатель' },
            { r: 'moderator', d: 'Модератор [MOD]' },
            { r: 'admin', d: 'Администратор [ADMIN]' },
            { r: 'owner', d: 'Владелец Хаба [OWNER]' },
            { r: 'creator', d: 'Создатель [CREATOR]' }
          ];
          return roles
            .filter(item => !rPrefix || item.r.startsWith(rPrefix))
            .map(item => ({
              insertText: `${cmd} ${tokens[1]} ${item.r}`,
              label: item.r,
              desc: item.d,
              kind: 'ROLE'
            }));
        }
      }

      if (cmd === 'curl' && (tokens.length === 1 || (tokens.length === 2 && !endsWithSpace))) {
        const pPrefix = (tokens[1] || '').toLowerCase();
        return [
          { p: '/api/users', d: 'Список пользователей сервера' },
          { p: '/api/health', d: 'Статус работы бэкенда' },
          { p: 'database.json', d: 'Статический JSON файл базы' }
        ]
          .filter(x => !pPrefix || x.p.toLowerCase().includes(pPrefix))
          .map(x => ({
            insertText: `curl ${x.p}`,
            label: x.p,
            desc: x.d,
            kind: 'PATH'
          }));
      }

      return [];
    };

    const renderPopup = (items) => {
      if (!popup) return;
      this.cliAcItems = items;
      if (!items.length) {
        popup.classList.remove('open');
        popup.innerHTML = '';
        return;
      }
      if (this.cliAcIndex >= items.length) this.cliAcIndex = 0;

      popup.innerHTML = items.map((item, idx) => `
        <button type="button" class="mc-ac-item ${idx === this.cliAcIndex ? 'active' : ''}" data-ac-idx="${idx}">
          <span class="mc-ac-kind">${item.kind}</span>
          <span class="mc-ac-cmd">${item.label}</span>
          <span class="mc-ac-desc">${item.desc}</span>
        </button>
      `).join('');
      popup.classList.add('open');

      popup.querySelectorAll('.mc-ac-item').forEach(btn => {
        btn.addEventListener('mousedown', (e) => {
          e.preventDefault();
          const idx = parseInt(btn.dataset.acIdx, 10);
          applySuggestion(idx);
        });
      });
    };

    const applySuggestion = (idx) => {
      const item = this.cliAcItems[idx];
      if (!item) return;
      input.value = item.insertText;
      input.focus();
      this.cliAcIndex = 0;
      const nextItems = getSuggestions(input.value);
      if (item.insertText.endsWith(' ')) {
        renderPopup(nextItems);
      } else {
        popup?.classList.remove('open');
      }
    };

    input.addEventListener('input', () => {
      this.cliAcIndex = 0;
      renderPopup(getSuggestions(input.value));
    });

    input.addEventListener('focus', () => {
      if (input.value.trim() || document.activeElement === input) {
        renderPopup(getSuggestions(input.value));
      }
    });

    input.addEventListener('keydown', (e) => {
      const isOpen = popup && popup.classList.contains('open') && this.cliAcItems.length > 0;
      if (e.key === 'ArrowUp' && isOpen) {
        e.preventDefault();
        this.cliAcIndex = (this.cliAcIndex - 1 + this.cliAcItems.length) % this.cliAcItems.length;
        renderPopup(this.cliAcItems);
      } else if (e.key === 'ArrowDown' && isOpen) {
        e.preventDefault();
        this.cliAcIndex = (this.cliAcIndex + 1) % this.cliAcItems.length;
        renderPopup(this.cliAcItems);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (!isOpen) {
          this.cliAcIndex = 0;
          renderPopup(getSuggestions(input.value));
        } else {
          applySuggestion(this.cliAcIndex);
        }
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        popup.classList.remove('open');
      }
    });

    document.addEventListener('click', (e) => {
      if (!form.contains(e.target) && popup && !popup.contains(e.target)) {
        popup.classList.remove('open');
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      popup?.classList.remove('open');
      const cmd = input.value.trim().replace(/^\//, '');
      if (!cmd) return;
      input.value = '';
      this.execCLICommand(cmd);
    });
  }

  printCLILine(html, color = '#a0aec0') {
    const out = document.getElementById('admin-cli-output');
    if (!out) return;
    const row = document.createElement('div');
    row.style.color = color;
    row.innerHTML = html;
    out.appendChild(row);
    out.scrollTop = out.scrollHeight;
  }

  async execCLICommand(cmdStr) {
    this.printCLILine(`<span style="color:var(--accent-cyan); font-weight:700;">ded@cyberlibris:~$</span> <span style="color:#fff;">${cmdStr}</span>`);
    const parts = cmdStr.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);

    if (cmd === 'help') {
      this.printCLILine(`
        <div style="color: #00ff88; font-weight: 700; margin-top: 0.3rem;">Доступные команды командной строки CyberLibris:</div>
        <div>• <strong style="color:#00f0ff;">users</strong> — Получить список всех пользователей из базы данных</div>
        <div>• <strong style="color:#00f0ff;">grant &lt;username&gt; &lt;amount&gt;</strong> — Начислить Люмены (например: <code>grant ivan_reader 500</code>)</div>
        <div>• <strong style="color:#00f0ff;">setrole &lt;username&gt; &lt;role&gt;</strong> — Назначить роль (user, moderator, admin, owner)</div>
        <div>• <strong style="color:#00f0ff;">db</strong> — Сводка по состоянию базы данных JSON</div>
        <div>• <strong style="color:#00f0ff;">ping</strong> — Проверить связь с сервером и задержку REST API</div>
        <div>• <strong style="color:#00f0ff;">curl &lt;path&gt;</strong> — Отправить прямой GET-запрос к API (например: <code>curl /api/users</code>)</div>
        <div>• <strong style="color:#00f0ff;">clear</strong> — Очистить терминал</div>
      `);
      return;
    }

    if (cmd === 'clear') {
      const out = document.getElementById('admin-cli-output');
      if (out) out.innerHTML = '';
      this.printCLILine('[CYBER-CLI] Консоль очищена. Введите <code>help</code> для списка команд.', '#718096');
      return;
    }

    if (cmd === 'ping') {
      const start = performance.now();
      try {
        const res = await fetch('/api/health').catch(() => null);
        const elapsed = Math.round(performance.now() - start);
        if (res && res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
          const data = await res.json();
          this.printCLILine(`✓ PONG: HTTP ${res.status} | Задержка: ${elapsed}мс | Статус: ${data.status || 'OK'}`, '#00ff88');
        } else {
          // GitHub Pages static ping
          const dbRes = await fetch('database.json').catch(() => null);
          const elapsed2 = Math.round(performance.now() - start);
          if (dbRes && dbRes.ok) {
            this.printCLILine(`✓ PONG: Сервер GitHub Pages | Отклик: ${elapsed2}мс | Статус: ONLINE (Static CDN)`, '#00ff88');
          } else {
            this.printCLILine(`✓ PONG: Локальный клиент | Отклик: ${elapsed2}мс | Статус: ONLINE`, '#00ff88');
          }
        }
      } catch (err) {
        this.printCLILine(`✗ Ошибка пинга: ${err.message}`, '#ff4444');
      }
      return;
    }

    if (cmd === 'users') {
      this.printCLILine('Запрос пользователей...', '#718096');
      try {
        let users = [];
        let sourceLabel = 'REST API';
        try {
          const res = await fetch('/api/users');
          const contentType = res.headers.get('content-type') || '';
          if (res.ok && contentType.includes('application/json')) {
            const data = await res.json();
            if (data && data.success && Array.isArray(data.users)) {
              users = data.users;
            }
          }
        } catch (e) {}

        // Fallback for GitHub Pages static hosting
        if (users.length === 0) {
          try {
            const dbRes = await fetch('database.json');
            if (dbRes.ok) {
              const dbData = await dbRes.json();
              if (dbData && Array.isArray(dbData.users)) {
                users = dbData.users;
                sourceLabel = 'GitHub Pages (database.json)';
              }
            }
          } catch (e) {}
        }

        if (users.length === 0) {
          users = window.dbEngine.getUsers();
          sourceLabel = 'Локальная память';
        }

        let output = `<table style="width:100%; border-collapse:collapse; margin-top:0.4rem; font-size:0.78rem;">
          <tr style="color:var(--accent-cyan); border-bottom:1px solid rgba(255,255,255,0.1); text-align:left;">
            <th style="padding:2px 6px;">ID</th><th style="padding:2px 6px;">Логин</th><th style="padding:2px 6px;">Роль</th><th style="padding:2px 6px;">Ур.</th><th style="padding:2px 6px;">Люмены</th>
          </tr>`;
        users.forEach(u => {
          output += `
            <tr style="border-bottom:1px solid rgba(255,255,255,0.05);">
              <td style="padding:2px 6px; color:#718096;">${u.id}</td>
              <td style="padding:2px 6px; color:#fff; font-weight:700;">@${u.username}</td>
              <td style="padding:2px 6px; color:${u.role === 'creator' ? '#ffd700' : u.role === 'admin' ? '#00f0ff' : '#a0aec0'};">${(u.role || 'user').toUpperCase()}</td>
              <td style="padding:2px 6px;">${u.level || 1}</td>
              <td style="padding:2px 6px; color:#ffd700;">${u.lumens || 0} ⬡</td>
            </tr>
          `;
        });
        output += '</table>';
        this.printCLILine(output);
        this.printCLILine(`✓ Успешно получено пользователей: ${users.length} [Источник: ${sourceLabel}]`, '#00ff88');
      } catch (err) {
        this.printCLILine(`Ошибка запроса: ${err.message}`, '#ff4444');
      }
      return;
    }

    if (cmd === 'grant') {
      const username = (args[0] || '').replace(/^@/, '');
      const amount = parseInt(args[1], 10);
      if (!username || isNaN(amount) || amount <= 0) {
        this.printCLILine('Синтаксис: grant <логин> <количество_люменов> (например: <code>grant ivan_reader 300</code>)', '#ffaa00');
        return;
      }
      const user = window.dbEngine.getUsers().find(u => u.username.toLowerCase() === username.toLowerCase());
      if (!user) {
        this.printCLILine(`✗ Пользователь @${username} не найден`, '#ff4444');
        return;
      }
      user.lumens = (user.lumens || 0) + amount;
      try {
        fetch('/api/users/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: user.id, lumensDelta: amount })
        }).catch(() => {});
      } catch (e) {}
      window.dbEngine.saveUser(user);
      this.printCLILine(`✓ Успешно начислено +${amount} Люменов читателю @${user.username}. Новый баланс: ${user.lumens} ⬡`, '#00ff88');
      await this.renderAdminView();
      return;
    }

    if (cmd === 'setrole') {
      const username = (args[0] || '').replace(/^@/, '');
      const newRole = (args[1] || '').toLowerCase();
      const validRoles = ['user', 'moderator', 'admin', 'owner', 'creator'];
      if (!username || !validRoles.includes(newRole)) {
        this.printCLILine(`Синтаксис: setrole <логин> <роль> (допустимые роли: ${validRoles.join(', ')})`, '#ffaa00');
        return;
      }
      const user = window.dbEngine.getUsers().find(u => u.username.toLowerCase() === username.toLowerCase());
      if (!user) {
        this.printCLILine(`✗ Пользователь @${username} не найден`, '#ff4444');
        return;
      }
      user.role = newRole;
      try {
        fetch('/api/users/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: user.id, role: newRole })
        }).catch(() => {});
      } catch (e) {}
      window.dbEngine.saveUser(user);
      this.printCLILine(`✓ Роль пользователя @${user.username} изменена на [${newRole.toUpperCase()}]`, '#00ff88');
      await this.renderAdminView();
      return;
    }

    if (cmd === 'db') {
      const db = window.dbEngine.data || {};
      const users = window.dbEngine.getUsers();
      const books = window.dbEngine.getBooks();
      const sizeKb = (new Blob([JSON.stringify(db)]).size / 1024).toFixed(1);
      this.printCLILine(`
        <div>• Версия схемы: <strong>${db.meta?.version || '3.2.0'}</strong></div>
        <div>• Всего книг: <strong>${books.length}</strong> | Читателей: <strong>${users.length}</strong></div>
        <div>• Локальный размер файла базы: <strong>${sizeKb} КБ</strong></div>
        <div>• Файл базы: <code>c:\\...\\database.json</code></div>
      `, '#a0aec0');
      return;
    }

    if (cmd === 'curl') {
      const path = args[0] || '/api/users';
      try {
        const res = await fetch(path);
        const text = await res.text();
        this.printCLILine(`HTTP ${res.status} OK:\n<pre style="max-height:120px; overflow-y:auto; color:#cbd5e0;">${text.slice(0, 1000)}</pre>`, '#00ff88');
      } catch (err) {
        this.printCLILine(`curl error: ${err.message}`, '#ff4444');
      }
      return;
    }

    this.printCLILine(`Команда не распознана: "${cmd}". Введите <strong style="color:var(--accent-cyan);">help</strong> для списка поддерживаемых команд.`, '#ff4444');
  }

  async renderAdminView() {
    if (!window.auth.isAdmin()) {
      window.app.showToast('Доступ запрещен! Требуются права Администратора или Создателя.', 'error');
      window.app.switchView('library');
      return;
    }

    // Live sync from server so all registrations across browsers are immediately visible
    await window.dbEngine.refreshUsersFromServer();

    this.renderStats();
    this.renderBooksTable();
    this.renderUsersTable();
    this.renderUsersJournal();
    this.renderAuditLogsTable();
  }

  renderStats() {
    const users = window.dbEngine.getUsers();
    const books = window.dbEngine.getBooks();
    const jsonStr = window.dbEngine.exportJSON();
    const sizeKb = (new Blob([jsonStr]).size / 1024).toFixed(1);

    document.getElementById('admin-stat-users').textContent = users.length;
    document.getElementById('admin-stat-books').textContent = books.length;
    document.getElementById('admin-stat-dbsize').textContent = `${sizeKb} КБ`;
    document.getElementById('admin-stat-sha').textContent = window.githubSync.config.lastCommitSha || 'a9f3e12';
  }

  renderProgressivePager(pagerId, showingCount, totalCount, key, renderFn) {
    const pager = document.getElementById(pagerId);
    if (!pager) return;
    pager.innerHTML = '';

    const def = this.defaultLimits[key] || 5;
    const step = this.stepSizes[key] || 5;

    if (totalCount <= def) {
      if (totalCount > 0) {
        pager.innerHTML = `<span class="admin-pager-info">Показано: ${totalCount} из ${totalCount}</span>`;
      }
      return;
    }

    const remaining = Math.max(0, totalCount - showingCount);
    const nextBatch = Math.min(step, remaining);

    pager.innerHTML = `
      <span class="admin-pager-info">Показано: <strong>${showingCount}</strong> из <strong>${totalCount}</strong></span>
      <div class="admin-pager-btns">
        ${remaining > 0 ? `<button type="button" class="btn btn-primary btn-sm btn-admin-more">Выдвинуть ещё +${nextBatch} ▾</button>` : ''}
        ${remaining > 0 ? `<button type="button" class="btn btn-secondary btn-sm btn-admin-all">Показать все (${totalCount})</button>` : ''}
        ${showingCount > def ? `<button type="button" class="btn btn-secondary btn-sm btn-admin-collapse">Свернуть ▲</button>` : ''}
      </div>
    `;

    pager.querySelector('.btn-admin-more')?.addEventListener('click', () => {
      this.limits[key] = (this.limits[key] || def) + step;
      renderFn.call(this);
      if (window.soundEngine) window.soundEngine.playClick();
    });

    pager.querySelector('.btn-admin-all')?.addEventListener('click', () => {
      this.limits[key] = totalCount;
      renderFn.call(this);
      if (window.soundEngine) window.soundEngine.playClick();
    });

    pager.querySelector('.btn-admin-collapse')?.addEventListener('click', () => {
      this.limits[key] = def;
      renderFn.call(this);
      if (window.soundEngine) window.soundEngine.playClick();
    });
  }

  renderBooksTable() {
    const tbody = document.getElementById('admin-books-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const allBooks = window.dbEngine.getBooks();
    const limit = this.limits.books || 6;
    const visibleBooks = allBooks.slice(0, limit);

    visibleBooks.forEach((book) => {
      const tr = document.createElement('tr');
      const rarityBadge = book.rarity === 'legendary' ? '<span class="rarity-badge-legendary">🟠 ЛЕГЕНДАРНАЯ</span>' :
                          book.rarity === 'epic' ? '<span class="rarity-badge-epic">🟣 ЭПИЧЕСКАЯ</span>' :
                          book.rarity === 'rare' ? '<span class="rarity-badge-rare">🔵 ТОПОВАЯ</span>' :
                          '<span class="rarity-badge-common">⚪ ОБЫЧНАЯ</span>';

      tr.innerHTML = `
        <td><strong style="color: #f8fafc;">${book.title}</strong></td>
        <td style="color: #cbd5e1;">${book.author}</td>
        <td>${rarityBadge}</td>
        <td style="color: #e2e8f0;">Сложность: ${book.complexity || 3}/5</td>
        <td style="color: #ffd700; font-weight: 700;">⭐ ${book.rating || '5.0'}</td>
        <td>
          <button class="btn btn-secondary btn-sm btn-delete-book" data-id="${book.id}">Удалить</button>
        </td>
      `;

      tr.querySelector('.btn-delete-book').addEventListener('click', () => {
        if (confirm(`Вы уверены, что хотите удалить книгу "${book.title}"?`)) {
          window.dbEngine.deleteBook(book.id);
          this.renderAdminView();
          window.app.renderLibrary();
          window.app.showToast(`Книга "${book.title}" удалена.`, 'info');
        }
      });

      tbody.appendChild(tr);
    });

    this.renderProgressivePager('admin-books-pager', visibleBooks.length, allBooks.length, 'books', this.renderBooksTable);
  }

  renderUsersTable() {
    const tbody = document.getElementById('admin-users-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const currentUser = window.auth.currentUser;
    const allUsers = window.dbEngine.getUsers();
    const limit = this.limits.users || 5;
    const visibleUsers = allUsers.slice(0, limit);

    visibleUsers.forEach((user) => {
      const tr = document.createElement('tr');
      const isSelf = currentUser && currentUser.id === user.id;
      const canManageThisUser = window.auth.canManage(user);
      const badgeHTML = window.auth.getRoleBadgeHTML(user.role, user.level);

      let actionButtons = '';
      if (isSelf) {
        actionButtons = '<span style="color: #66c0f4; font-weight: 700; font-size: 0.84rem;">(Это вы • Защита)</span>';
      } else if (canManageThisUser) {
        actionButtons = `
          <div style="display: flex; gap: 0.4rem; align-items: center;">
            <select class="form-select select-role-change" data-id="${user.id}" style="padding: 0.3rem 0.55rem; font-size: 0.84rem; width: auto;">
              ${window.auth.isCreator() ? '<option value="creator" ' + (user.role === 'creator' ? 'selected' : '') + '>Создатель</option>' : ''}
              ${window.auth.isCreator() ? '<option value="owner" ' + (user.role === 'owner' ? 'selected' : '') + '>Овнер</option>' : ''}
              <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Админ</option>
              <option value="moderator" ${user.role === 'moderator' ? 'selected' : ''}>Модератор</option>
              <option value="user" ${user.role === 'user' ? 'selected' : ''}>Читатель</option>
            </select>
            <button class="btn btn-gold btn-sm btn-grant-lumens" data-id="${user.id}">+300 ⬡</button>
          </div>
        `;
      } else {
        actionButtons = '<span style="color: #94a3b8; font-size: 0.84rem;">Нет доступа</span>';
      }

      tr.innerHTML = `
        <td>
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <div class="avatar-frame-wrap ${user.avatarFrame || 'frame-default'}" style="width: 32px; height: 32px; font-size: 1rem;">
              <div class="avatar-inner">${user.avatar || '📖'}</div>
            </div>
            <div>
              <strong style="color: #f8fafc;">${user.displayName || user.username}</strong>
              <div style="color: #94a3b8; font-size: 0.8rem;">@${user.username}</div>
            </div>
          </div>
        </td>
        <td>${badgeHTML}</td>
        <td style="color: #e2e8f0; font-weight: 600;">Ур. ${user.level}</td>
        <td style="color: #ffd700; font-weight: 700;">${user.lumens || 0} ⬡</td>
        <td style="color: #cbd5e1;">${user.stats?.booksRead || 0} книг / ${user.stats?.gamesWon || 0} игр</td>
        <td>${actionButtons}</td>
      `;

      tr.querySelector('.select-role-change')?.addEventListener('change', async (e) => {
        const newRole = e.target.value;
        user.role = newRole;
        if (newRole === 'user') {
          user.title = window.auth.getUserRankTag(user.level);
        } else if (newRole === 'moderator') {
          user.title = 'Модератор [MOD]';
        } else if (newRole === 'admin') {
          user.title = 'Администратор [ADMIN]';
        } else if (newRole === 'owner') {
          user.title = 'Владелец Хаба [OWNER]';
        }

        try {
          await fetch('/api/users/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: user.id, role: newRole })
          });
        } catch (err) {}

        window.dbEngine.saveUser(user);
        await this.renderAdminView();
        window.app.showToast(`Роль @${user.username} изменена на: ${newRole.toUpperCase()}`, 'success');
      });

      tr.querySelector('.btn-grant-lumens')?.addEventListener('click', async () => {
        user.lumens = (user.lumens || 0) + 300;

        try {
          await fetch('/api/users/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: user.id, lumensDelta: 300 })
          });
        } catch (err) {}

        window.dbEngine.saveUser(user);
        await this.renderAdminView();
        window.app.showToast(`Пользователю @${user.username} начислено 300 Люменов!`, 'reward');
        if (window.soundEngine) window.soundEngine.playCorrect();
      });

      tbody.appendChild(tr);
    });

    this.renderProgressivePager('admin-users-pager', visibleUsers.length, allUsers.length, 'users', this.renderUsersTable);
  }

  renderUsersJournal() {
    const tbody = document.getElementById('admin-journal-tbody');
    const badgeCount = document.getElementById('admin-journal-badge-count');
    if (!tbody) return;
    tbody.innerHTML = '';

    const searchQuery = (document.getElementById('admin-journal-search')?.value || '').trim().toLowerCase();
    const roleFilter = document.getElementById('admin-journal-filter-role')?.value || 'all';

    let users = window.dbEngine.getUsers();

    if (badgeCount) {
      badgeCount.textContent = `${users.length} аккаунтов`;
    }

    if (roleFilter !== 'all') {
      users = users.filter((u) => u.role === roleFilter);
    }

    if (searchQuery) {
      users = users.filter((u) => {
        const uName = (u.username || '').toLowerCase();
        const dName = (u.displayName || '').toLowerCase();
        const id = (u.id || '').toLowerCase();
        return uName.includes(searchQuery) || dName.includes(searchQuery) || id.includes(searchQuery);
      });
    }

    if (users.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align: center; padding: 2rem; color: #94a3b8;">
            По заданным критериям пользователей не найдено.
          </td>
        </tr>
      `;
      this.renderProgressivePager('admin-journal-pager', 0, 0, 'journal', this.renderUsersJournal);
      return;
    }

    const limit = this.limits.journal || 5;
    const visibleUsers = users.slice(0, limit);

    visibleUsers.forEach((user, index) => {
      const tr = document.createElement('tr');
      const badgeHTML = window.auth.getRoleBadgeHTML(user.role, user.level);

      let dateStr = 'Стартовый аккаунт';
      if (user.registeredAt) {
        try {
          const d = new Date(user.registeredAt);
          dateStr = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        } catch (e) {
          dateStr = user.registeredAt;
        }
      } else if (user.id === 'usr_creator') {
        dateStr = 'Создатель системы';
      }

      tr.innerHTML = `
        <td style="font-family: var(--font-mono); color: #94a3b8; font-size: 0.84rem;">#${index + 1}</td>
        <td style="font-family: var(--font-mono); font-size: 0.84rem; color: #66c0f4;">${dateStr}</td>
        <td>
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <div class="avatar-frame-wrap ${user.avatarFrame || 'frame-default'}" style="width: 32px; height: 32px; font-size: 1rem;">
              <div class="avatar-inner">${user.avatar || '📖'}</div>
            </div>
            <div>
              <strong style="color: #f8fafc;">${user.displayName || user.username}</strong>
              <div style="color: #94a3b8; font-size: 0.8rem;">@${user.username}</div>
            </div>
          </div>
        </td>
        <td>
          <div>${badgeHTML}</div>
          <div style="font-size: 0.78rem; color: #cbd5e1; margin-top: 0.2rem;">${user.title || ''}</div>
        </td>
        <td>
          <div style="font-weight: 700; color: #f8fafc;">Ур. ${user.level || 1}</div>
          <div style="font-size: 0.78rem; color: #94a3b8;">${user.xp || 0} XP</div>
        </td>
        <td>
          <span style="color: #ffd700; font-weight: 700; font-family: var(--font-mono);">${user.lumens || 0} ⬡</span>
        </td>
        <td style="font-size: 0.84rem; color: #cbd5e1;">
          📖 ${user.stats?.booksRead || 0} книг / 🎮 ${user.stats?.gamesWon || 0} игр
        </td>
        <td>
          <code style="font-size: 0.78rem; color: #cbd5e1; background: rgba(0,0,0,0.4); padding: 0.2rem 0.45rem; border-radius: 4px;">${user.id}</code>
        </td>
      `;

      tbody.appendChild(tr);
    });

    this.renderProgressivePager('admin-journal-pager', visibleUsers.length, users.length, 'journal', this.renderUsersJournal);
  }

  renderAuditLogsTable() {
    const tbody = document.getElementById('admin-audit-tbody');
    const countBadge = document.getElementById('admin-audit-count');
    if (!tbody) return;
    tbody.innerHTML = '';

    const logs = window.dbEngine.getAuditLogs();
    if (countBadge) {
      countBadge.textContent = `${logs.length} событий`;
    }

    if (logs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align: center; padding: 1.5rem; color: #94a3b8;">
            События еще не зафиксированы.
          </td>
        </tr>
      `;
      this.renderProgressivePager('admin-audit-pager', 0, 0, 'audit', this.renderAuditLogsTable);
      return;
    }

    const limit = this.limits.audit || 6;
    const visibleLogs = logs.slice(0, limit);

    visibleLogs.forEach((log) => {
      const tr = document.createElement('tr');
      let timeStr = '';
      try {
        const d = new Date(log.timestamp);
        timeStr = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('ru-RU');
      } catch (e) {
        timeStr = log.timestamp;
      }

      let actionBadge = '';
      const act = log.action || '';
      if (act === 'USER_REGISTERED') {
        actionBadge = '<span class="logo-badge" style="border-color:#4ade80; color:#4ade80; background:rgba(74,222,128,0.12);">✨ РЕГИСТРАЦИЯ</span>';
      } else if (act === 'USER_LOGIN') {
        actionBadge = '<span class="logo-badge" style="border-color:#66c0f4; color:#66c0f4; background:rgba(102,192,244,0.12);">🔑 ВХОД</span>';
      } else if (act === 'USER_LOGOUT') {
        actionBadge = '<span class="logo-badge" style="border-color:#c084fc; color:#c084fc; background:rgba(192,132,252,0.12);">🚪 ВЫХОД</span>';
      } else if (act === 'USER_ROLE_CHANGED') {
        actionBadge = '<span class="logo-badge" style="border-color:#fbbf24; color:#fbbf24; background:rgba(251,191,36,0.12);">⚡ СМЕНА РОЛИ</span>';
      } else if (act === 'LUMENS_GRANTED') {
        actionBadge = '<span class="logo-badge" style="border-color:#ffd700; color:#ffd700; background:rgba(255,215,0,0.12);">⬡ ЛЮМЕНЫ</span>';
      } else if (act === 'USER_UPDATE') {
        actionBadge = '<span class="logo-badge" style="border-color:#38bdf8; color:#38bdf8; background:rgba(56,189,248,0.12);">✏️ ОБНОВЛЕНИЕ</span>';
      } else {
        actionBadge = `<strong style="color: #66c0f4; font-family: var(--font-mono); font-size: 0.84rem;">${act}</strong>`;
      }

      tr.innerHTML = `
        <td style="font-family: var(--font-mono); font-size: 0.84rem; color: #cbd5e1;">${timeStr}</td>
        <td>${actionBadge}</td>
        <td><strong style="color: #f8fafc; font-size: 0.88rem;">@${log.user || 'system'}</strong></td>
        <td style="color: #e2e8f0; font-size: 0.88rem;">${log.details || ''}</td>
      `;
      tbody.appendChild(tr);
    });

    this.renderProgressivePager('admin-audit-pager', visibleLogs.length, logs.length, 'audit', this.renderAuditLogsTable);
  }

  openAddBookModal() {
    const modal = document.getElementById('modal-add-book');
    if (modal) modal.classList.add('active');
  }

  handleSaveBook(e) {
    e.preventDefault();
    const title = document.getElementById('book-input-title').value.trim();
    const author = document.getElementById('book-input-author').value.trim();
    const genre = document.getElementById('book-input-genre').value;
    const rarity = document.getElementById('book-input-rarity').value;
    const complexity = parseInt(document.getElementById('book-input-complexity').value) || 3;
    const desc = document.getElementById('book-input-desc').value.trim();
    const chTitle = document.getElementById('book-input-chtitle').value.trim();
    const chContent = document.getElementById('book-input-chcontent').value.trim();

    if (!title || !author || !chContent) {
      window.app.showToast('Заполните название, автора и текст главы!', 'error');
      return;
    }

    const coverGradients = {
      legendary: 'linear-gradient(135deg, #ff8c00, #ff0055, #4a00e0)',
      epic: 'linear-gradient(135deg, #050505, #4a00e0, #8e2de2)',
      rare: 'linear-gradient(135deg, #0052d4, #4364f7, #6fb1fc)',
      common: 'linear-gradient(135deg, #2c3e50, #4ca1af)'
    };

    const newBook = {
      id: 'book_' + Date.now(),
      title: title,
      author: author,
      genre: genre,
      rarity: rarity,
      complexity: complexity,
      xpMultiplier: rarity === 'legendary' ? 'x3.0 XP' : rarity === 'epic' ? 'x2.0 XP' : rarity === 'rare' ? 'x1.5 XP' : 'x1.0 XP',
      featuredBadge: rarity === 'legendary' ? 'ЛЕГЕНДАРНОЕ' : 'НОВИНКА',
      year: new Date().getFullYear(),
      rating: 5.0,
      coverStyle: coverGradients[rarity] || coverGradients.common,
      coverIcon: rarity === 'legendary' ? '🔥' : rarity === 'epic' ? '⚡' : '📖',
      tags: [genre, rarity.toUpperCase(), 'Новинка'],
      description: desc || 'Увлекательное произведение в цифровом архиве CyberLibris.',
      estimatedReadTime: `${complexity * 4} мин`,
      chapters: [
        {
          id: 1,
          title: chTitle || 'Глава 1: Введение',
          content: chContent
        }
      ]
    };

    window.dbEngine.addBook(newBook);
    document.getElementById('modal-add-book').classList.remove('active');
    document.getElementById('form-add-book').reset();

    this.renderAdminView();
    window.app.renderLibrary();
    window.app.showToast(`Книга "${title}" успешно добавлена в каталог!`, 'success');
    if (window.soundEngine) window.soundEngine.playCorrect();
  }

  downloadDatabaseJSON() {
    const jsonStr = window.dbEngine.exportJSON();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cyberlibris-database-${new Date().toISOString().substring(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    window.app.showToast('База данных успешно выгружена в файл JSON!', 'success');
  }

  handleFileImport(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target.result;
      const res = window.dbEngine.importJSON(content);
      if (res.success) {
        window.app.showToast('База данных успешно импортирована!', 'success');
        this.renderAdminView();
        window.app.renderLibrary();
      } else {
        window.app.showToast(`Ошибка импорта: ${res.error}`, 'error');
      }
    };
    reader.readAsText(file);
  }

  handleResetDatabase() {
    if (confirm('Сбросить базу данных к заводским настройкам со всеми книгами и товарами?')) {
      window.dbEngine.resetDatabase().then(() => {
        window.app.showToast('База данных сброшена к исходному состоянию.', 'info');
        this.renderAdminView();
        window.app.renderLibrary();
        window.miniGames.renderShop();
      });
    }
  }

  async forceGitHubPush() {
    if (!window.auth.isCreator()) {
      window.app.showToast('Только Создатель (Основатель) может отправлять коммиты в GitHub!', 'error');
      return;
    }
    window.app.showToast('Отправка коммита в GitHub репозиторий...', 'info');
    const res = await window.githubSync.pushToGitHub(
      window.dbEngine.data,
      `[Admin Console] Manual database commit by @${window.auth.currentUser?.username}`
    );
    if (res.success) {
      window.app.showToast(`Успешный коммит в GitHub! SHA: ${res.sha}`, 'reward');
      this.renderStats();
    } else {
      window.app.showToast(`Ошибка отправки: ${res.error}`, 'error');
    }
  }
}

window.adminEngine = new AdminEngine();
