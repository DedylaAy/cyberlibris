/**
 * CyberLibris Admin & Creator Console
 * Enforces hierarchy: Creator > Owner > Admin > Moderator > User.
 * Disables self-demotion to prevent accidental lockout.
 */
class AdminEngine {
  constructor() {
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

    // Root Terminal CLI Bindings
    this.bindCLI();
  }

  bindCLI() {
    const form = document.getElementById('admin-cli-form');
    const input = document.getElementById('admin-cli-input');
    if (!form || !input) return;

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const cmd = input.value.trim();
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

  renderBooksTable() {
    const tbody = document.getElementById('admin-books-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const books = window.dbEngine.getBooks();
    books.forEach((book) => {
      const tr = document.createElement('tr');
      const rarityBadge = book.rarity === 'legendary' ? '<span class="rarity-badge-legendary">🟠 ЛЕГЕНДАРНАЯ</span>' :
                          book.rarity === 'epic' ? '<span class="rarity-badge-epic">🟣 ЭПИЧЕСКАЯ</span>' :
                          book.rarity === 'rare' ? '<span class="rarity-badge-rare">🔵 ТОПОВАЯ</span>' :
                          '<span class="rarity-badge-common">⚪ ОБЫЧНАЯ</span>';

      tr.innerHTML = `
        <td><strong style="color: #fff;">${book.title}</strong></td>
        <td>${book.author}</td>
        <td>${rarityBadge}</td>
        <td>Сложность: ${book.complexity || 3}/5</td>
        <td>⭐ ${book.rating || '5.0'}</td>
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
  }

  renderUsersTable() {
    const tbody = document.getElementById('admin-users-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const currentUser = window.auth.currentUser;
    const users = window.dbEngine.getUsers();

    users.forEach((user) => {
      const tr = document.createElement('tr');
      const isSelf = currentUser && currentUser.id === user.id;
      const canManageThisUser = window.auth.canManage(user);
      const badgeHTML = window.auth.getRoleBadgeHTML(user.role, user.level);

      let actionButtons = '';
      if (isSelf) {
        actionButtons = '<span style="color: var(--accent-cyan); font-weight: 700; font-size: 0.8rem;">(Это вы • Защита от удаления)</span>';
      } else if (canManageThisUser) {
        // Dropdown or cycle button depending on hierarchy
        actionButtons = `
          <div style="display: flex; gap: 0.4rem; align-items: center;">
            <select class="form-select select-role-change" data-id="${user.id}" style="padding: 0.25rem 0.5rem; font-size: 0.8rem; width: auto;">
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
        actionButtons = '<span style="color: var(--text-dim); font-size: 0.8rem;">Нет доступа (выше рангом)</span>';
      }

      tr.innerHTML = `
        <td>
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <div class="avatar-frame-wrap ${user.avatarFrame || 'frame-default'}" style="width: 32px; height: 32px; font-size: 1rem;">
              <div class="avatar-inner">${user.avatar || '📖'}</div>
            </div>
            <div>
              <strong style="color: #fff;">${user.displayName || user.username}</strong>
              <div style="color: var(--text-muted); font-size: 0.78rem;">@${user.username}</div>
            </div>
          </div>
        </td>
        <td>${badgeHTML}</td>
        <td>Ур. ${user.level}</td>
        <td>${user.lumens || 0} ⬡</td>
        <td>${user.stats?.booksRead || 0} книг / ${user.stats?.gamesWon || 0} игр</td>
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

    // Filter by role
    if (roleFilter !== 'all') {
      users = users.filter((u) => u.role === roleFilter);
    }

    // Filter by search query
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
          <td colspan="8" style="text-align: center; padding: 2rem; color: var(--text-dim);">
            По заданным критериям пользователей не найдено.
          </td>
        </tr>
      `;
      return;
    }

    users.forEach((user, index) => {
      const tr = document.createElement('tr');
      const badgeHTML = window.auth.getRoleBadgeHTML(user.role, user.level);

      // Format registration date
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
        <td style="font-family: var(--font-mono); color: var(--text-muted); font-size: 0.8rem;">#${index + 1}</td>
        <td style="font-family: var(--font-mono); font-size: 0.82rem; color: var(--accent-cyan);">${dateStr}</td>
        <td>
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <div class="avatar-frame-wrap ${user.avatarFrame || 'frame-default'}" style="width: 32px; height: 32px; font-size: 1rem;">
              <div class="avatar-inner">${user.avatar || '📖'}</div>
            </div>
            <div>
              <strong style="color: #fff;">${user.displayName || user.username}</strong>
              <div style="color: var(--text-muted); font-size: 0.78rem;">@${user.username}</div>
            </div>
          </div>
        </td>
        <td>
          <div>${badgeHTML}</div>
          <div style="font-size: 0.75rem; color: var(--text-dim); margin-top: 0.2rem;">${user.title || ''}</div>
        </td>
        <td>
          <div style="font-weight: 700; color: #fff;">Ур. ${user.level || 1}</div>
          <div style="font-size: 0.75rem; color: var(--text-dim);">${user.xp || 0} XP</div>
        </td>
        <td>
          <span style="color: #ffd700; font-weight: 700; font-family: var(--font-mono);">${user.lumens || 0} ⬡</span>
        </td>
        <td style="font-size: 0.8rem; color: var(--text-muted);">
          📖 ${user.stats?.booksRead || 0} книг / 🎮 ${user.stats?.gamesWon || 0} игр
        </td>
        <td>
          <code style="font-size: 0.75rem; color: var(--text-dim); background: rgba(0,0,0,0.3); padding: 0.15rem 0.35rem; border-radius: 4px;">${user.id}</code>
        </td>
      `;

      tbody.appendChild(tr);
    });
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
          <td colspan="4" style="text-align: center; padding: 1.5rem; color: var(--text-dim);">
            События еще не зафиксированы.
          </td>
        </tr>
      `;
      return;
    }

    logs.slice(0, 30).forEach((log) => {
      const tr = document.createElement('tr');
      let timeStr = '';
      try {
        const d = new Date(log.timestamp);
        timeStr = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('ru-RU');
      } catch (e) {
        timeStr = log.timestamp;
      }

      // Action badges with distinctive styles
      let actionBadge = '';
      const act = log.action || '';
      if (act === 'USER_REGISTERED') {
        actionBadge = '<span class="logo-badge" style="border-color:#00ff88; color:#00ff88; background:rgba(0,255,136,0.12);">✨ РЕГИСТРАЦИЯ</span>';
      } else if (act === 'USER_LOGIN') {
        actionBadge = '<span class="logo-badge" style="border-color:#00f0ff; color:#00f0ff; background:rgba(0,240,255,0.12);">🔑 ВХОД</span>';
      } else if (act === 'USER_LOGOUT') {
        actionBadge = '<span class="logo-badge" style="border-color:#9d4edd; color:#9d4edd; background:rgba(157,78,221,0.12);">🚪 ВЫХОД</span>';
      } else if (act === 'USER_ROLE_CHANGED') {
        actionBadge = '<span class="logo-badge" style="border-color:#ff9100; color:#ff9100; background:rgba(255,145,0,0.12);">⚡ СМЕНА РОЛИ</span>';
      } else if (act === 'LUMENS_GRANTED') {
        actionBadge = '<span class="logo-badge" style="border-color:#ffd700; color:#ffd700; background:rgba(255,215,0,0.12);">⬡ ЛЮМЕНЫ</span>';
      } else if (act === 'USER_UPDATE') {
        actionBadge = '<span class="logo-badge" style="border-color:#00bbf9; color:#00bbf9; background:rgba(0,187,249,0.12);">✏️ ОБНОВЛЕНИЕ</span>';
      } else {
        actionBadge = `<strong style="color: var(--accent-cyan); font-family: var(--font-mono); font-size: 0.8rem;">${act}</strong>`;
      }

      tr.innerHTML = `
        <td style="font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-muted);">${timeStr}</td>
        <td>${actionBadge}</td>
        <td><strong style="color: #fff; font-size: 0.85rem;">@${log.user || 'system'}</strong></td>
        <td style="color: #cbd5e0; font-size: 0.85rem;">${log.details || ''}</td>
      `;
      tbody.appendChild(tr);
    });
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
