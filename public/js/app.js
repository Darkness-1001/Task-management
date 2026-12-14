(function () {
  'use strict';

  var root = document.documentElement;
  var THEME_KEY = 'taskflow-theme';
  var I18N = window.TASKFLOW_I18N || {};
  function t(key) { return I18N[key] || key; }

  /* =========================================================
     Theme (Light / Dark)
     ========================================================= */
  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    var label = theme === 'dark' ? t('theme.toLight') : t('theme.toDark');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }

  applyTheme(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

  document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* storage bị chặn */ }
    });
  });

  if (window.matchMedia) {
    var media = window.matchMedia('(prefers-color-scheme: dark)');
    if (media.addEventListener) {
      media.addEventListener('change', function (event) {
        var saved = null;
        try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
        if (!saved) applyTheme(event.matches ? 'dark' : 'light');
      });
    }
  }

  /* =========================================================
     Dropdown menus (ngôn ngữ, tài khoản)
     ========================================================= */
  var openDropdown = null;

  function closeDropdown(focusToggle) {
    if (!openDropdown) return;
    var current = openDropdown;
    openDropdown = null;
    current.menu.hidden = true;
    current.toggle.setAttribute('aria-expanded', 'false');
    if (focusToggle) current.toggle.focus();
  }

  function menuItems(menu) {
    return Array.prototype.slice.call(menu.querySelectorAll('.menu-item'));
  }

  document.querySelectorAll('[data-dropdown]').forEach(function (wrapper) {
    var toggle = wrapper.querySelector('[data-dropdown-toggle]');
    var menu = wrapper.querySelector('[data-dropdown-menu]');
    if (!toggle || !menu) return;

    function open(focusFirst) {
      closeSelect();
      if (openDropdown && openDropdown.menu !== menu) closeDropdown(false);
      openDropdown = { toggle: toggle, menu: menu };
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      if (focusFirst) {
        var items = menuItems(menu);
        var selected = menu.querySelector('.is-selected') || items[0];
        if (selected) selected.focus();
      }
    }

    toggle.addEventListener('click', function (event) {
      event.stopPropagation();
      if (openDropdown && openDropdown.menu === menu) closeDropdown(false); else open(false);
    });
    toggle.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open(true);
      }
    });
    menu.addEventListener('keydown', function (event) {
      var items = menuItems(menu);
      var index = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length].focus(); }
      if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length].focus(); }
      if (event.key === 'Home') { event.preventDefault(); items[0].focus(); }
      if (event.key === 'End') { event.preventDefault(); items[items.length - 1].focus(); }
      if (event.key === 'Tab') closeDropdown(false);
    });
  });

  document.addEventListener('click', function (event) {
    if (openDropdown && !openDropdown.menu.contains(event.target)) closeDropdown(false);
  });

  /* =========================================================
     Custom select: thay giao diện <select> mặc định của trình duyệt.
     <select> gốc vẫn giữ trong form để gửi dữ liệu và chạy khi tắt JS.
     ========================================================= */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var PRIORITY_PATHS = {
    HIGH: 'M3.5 9.5L8 5l4.5 4.5M3.5 13L8 8.5l4.5 4.5',
    MEDIUM: 'M3 6h10M3 10h10',
    LOW: 'M3.5 3L8 7.5 12.5 3M3.5 6.5L8 11l4.5-4.5',
  };
  var STATUS_TONES = { TODO: 'todo', IN_PROGRESS: 'progress', COMPLETED: 'done' };
  var openSelect = null;
  var uid = 0;

  function svg(viewBox, d, className) {
    var el = document.createElementNS(SVG_NS, 'svg');
    el.setAttribute('viewBox', viewBox);
    el.setAttribute('aria-hidden', 'true');
    if (className) el.setAttribute('class', className);
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    el.appendChild(path);
    return el;
  }

  // Icon theo giá trị: ưu tiên -> mũi tên, trạng thái -> chấm màu.
  function optionIcon(value) {
    if (PRIORITY_PATHS[value]) {
      var wrap = document.createElement('span');
      wrap.className = 'priority priority-' + value.toLowerCase();
      wrap.appendChild(svg('0 0 16 16', PRIORITY_PATHS[value]));
      return wrap;
    }
    if (STATUS_TONES[value]) {
      var dot = document.createElement('span');
      dot.className = 'dot dot-' + STATUS_TONES[value];
      return dot;
    }
    return null;
  }

  function closeSelect(focusTrigger) {
    if (!openSelect) return;
    var current = openSelect;
    openSelect = null;
    current.list.hidden = true;
    current.list.classList.remove('is-up');
    current.trigger.setAttribute('aria-expanded', 'false');
    current.wrapper.classList.remove('is-open');
    if (focusTrigger) current.trigger.focus();
  }

  function positionList(state) {
    var rect = state.trigger.getBoundingClientRect();
    var list = state.list;
    list.style.minWidth = Math.max(rect.width, 180) + 'px';
    list.style.left = '0px';
    list.style.top = '0px';
    var height = list.offsetHeight;
    var width = list.offsetWidth;
    var spaceBelow = window.innerHeight - rect.bottom;
    var up = spaceBelow < height + 12 && rect.top > spaceBelow;
    var top = up ? rect.top - height - 4 : rect.bottom + 4;
    var left = Math.min(rect.left, window.innerWidth - width - 8);
    list.style.top = Math.max(8, top) + 'px';
    list.style.left = Math.max(8, left) + 'px';
    list.classList.toggle('is-up', up);
  }

  function enhanceSelect(select) {
    if (select.dataset.enhanced) return;
    select.dataset.enhanced = 'true';
    var variant = select.dataset.select || 'field';
    var id = 'tf-select-' + (++uid);

    var wrapper = document.createElement('div');
    wrapper.className = 'select select-' + variant;
    if (select.classList.contains('lozenge-lg')) wrapper.classList.add('select-lg');

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', id);
    if (select.id) {
      // Giữ liên kết với <label for="...">
      var label = document.querySelector('label[for="' + select.id + '"]');
      trigger.id = select.id + '-trigger';
      if (label) {
        label.setAttribute('for', trigger.id);
        trigger.setAttribute('aria-labelledby', (label.id || (label.id = select.id + '-label')) + ' ' + trigger.id);
      }
    }
    if (select.getAttribute('aria-label')) trigger.setAttribute('aria-label', select.getAttribute('aria-label'));

    var valueEl = document.createElement('span');
    valueEl.className = 'select-value';
    trigger.appendChild(valueEl);
    trigger.appendChild(svg('0 0 24 24', 'M7 10l5 5 5-5', 'select-chevron'));

    var list = document.createElement('ul');
    list.className = 'select-list select-list-' + variant;
    list.id = id;
    list.setAttribute('role', 'listbox');
    list.tabIndex = -1;
    list.hidden = true;
    if (select.getAttribute('aria-label')) list.setAttribute('aria-label', select.getAttribute('aria-label'));

    var state = { select: select, wrapper: wrapper, trigger: trigger, list: list, active: -1 };

    Array.prototype.forEach.call(select.options, function (option, index) {
      var item = document.createElement('li');
      item.className = 'select-option';
      item.id = id + '-opt-' + index;
      item.setAttribute('role', 'option');
      item.dataset.value = option.value;
      var icon = optionIcon(option.value);
      if (icon) item.appendChild(icon);
      var text = document.createElement('span');
      text.className = 'select-option-text';
      text.textContent = option.textContent.trim();
      item.appendChild(text);
      item.appendChild(svg('0 0 24 24', 'M5 12.5l4.2 4.2L19 7', 'select-check'));
      item.addEventListener('mousemove', function () { setActive(state, index); });
      item.addEventListener('click', function (event) {
        event.stopPropagation();
        choose(state, index);
      });
      list.appendChild(item);
    });

    select.parentNode.insertBefore(wrapper, select);
    wrapper.appendChild(select);
    wrapper.appendChild(trigger);
    document.body.appendChild(list);
    select.classList.add('select-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    select.syncCustom = function () { sync(state); };
    select.addEventListener('change', function () { sync(state); });
    sync(state);

    trigger.addEventListener('click', function (event) {
      event.stopPropagation();
      if (openSelect === state) closeSelect(false); else open(state);
    });
    trigger.addEventListener('keydown', function (event) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].indexOf(event.key) !== -1) {
        event.preventDefault();
        open(state);
      }
    });
    list.addEventListener('keydown', function (event) { onListKey(state, event); });
    // Trên thẻ kéo thả: không để nút chọn kích hoạt kéo.
    trigger.addEventListener('mousedown', function (event) { event.stopPropagation(); });
  }

  function sync(state) {
    var select = state.select;
    var option = select.options[select.selectedIndex];
    var variant = select.dataset.select;
    var valueEl = state.trigger.querySelector('.select-value');
    valueEl.textContent = '';

    if (variant === 'filter') {
      var prefix = document.createElement('span');
      prefix.className = 'select-prefix';
      prefix.textContent = select.dataset.label || '';
      valueEl.appendChild(prefix);
      if (option && option.value) {
        var chosen = document.createElement('span');
        chosen.className = 'select-badge';
        chosen.textContent = option.textContent.trim();
        valueEl.appendChild(chosen);
      }
      state.wrapper.classList.toggle('is-active', Boolean(option && option.value));
    } else {
      if (variant !== 'lozenge' && option) {
        var icon = optionIcon(option.value);
        if (icon) valueEl.appendChild(icon);
      }
      var text = document.createElement('span');
      text.className = 'select-value-text';
      text.textContent = option ? option.textContent.trim() : '';
      valueEl.appendChild(text);
    }

    if (variant === 'lozenge' && option) {
      ['todo', 'in_progress', 'completed'].forEach(function (tone) {
        state.wrapper.classList.toggle('lozenge-' + tone, option.value.toLowerCase() === tone);
      });
    }

    Array.prototype.forEach.call(state.list.children, function (item, index) {
      var selected = index === select.selectedIndex;
      item.classList.toggle('is-selected', selected);
      item.setAttribute('aria-selected', String(selected));
    });
  }

  function setActive(state, index) {
    var items = state.list.children;
    if (!items.length) return;
    index = (index + items.length) % items.length;
    state.active = index;
    Array.prototype.forEach.call(items, function (item, i) { item.classList.toggle('is-active', i === index); });
    state.list.setAttribute('aria-activedescendant', items[index].id);
    items[index].scrollIntoView({ block: 'nearest' });
  }

  function open(state) {
    closeDropdown(false);
    if (openSelect && openSelect !== state) closeSelect(false);
    openSelect = state;
    state.list.hidden = false;
    state.trigger.setAttribute('aria-expanded', 'true');
    state.wrapper.classList.add('is-open');
    positionList(state);
    setActive(state, Math.max(0, state.select.selectedIndex));
    state.list.focus({ preventScroll: true });
  }

  function choose(state, index) {
    var select = state.select;
    var changed = select.selectedIndex !== index;
    select.selectedIndex = index;
    closeSelect(true);
    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function onListKey(state, event) {
    var count = state.list.children.length;
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); setActive(state, state.active + 1); break;
      case 'ArrowUp': event.preventDefault(); setActive(state, state.active - 1); break;
      case 'Home': event.preventDefault(); setActive(state, 0); break;
      case 'End': event.preventDefault(); setActive(state, count - 1); break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (state.active >= 0) choose(state, state.active);
        break;
      case 'Escape': event.preventDefault(); closeSelect(true); break;
      case 'Tab': closeSelect(false); break;
      default:
        // Gõ chữ cái đầu để nhảy tới lựa chọn.
        if (event.key.length === 1) {
          var key = event.key.toLowerCase();
          for (var i = 1; i <= count; i += 1) {
            var idx = (state.active + i) % count;
            if (state.list.children[idx].textContent.trim().toLowerCase().indexOf(key) === 0) { setActive(state, idx); break; }
          }
        }
    }
  }

  document.querySelectorAll('select[data-select]').forEach(enhanceSelect);

  document.addEventListener('click', function (event) {
    if (openSelect && !openSelect.list.contains(event.target)) closeSelect(false);
  });
  // Khi cuộn/đổi kích thước: đặt lại vị trí danh sách; đóng nếu nút chọn đã ra khỏi màn hình.
  function repositionSelect(event) {
    if (!openSelect || (event && openSelect.list.contains(event.target))) return;
    var rect = openSelect.trigger.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.width === 0) closeSelect(false);
    else positionList(openSelect);
  }
  window.addEventListener('resize', function () { repositionSelect(); });
  document.addEventListener('scroll', repositionSelect, true);

  /* =========================================================
     Mobile sidebar
     ========================================================= */
  var sidebarBtn = document.querySelector('[data-sidebar-toggle]');
  var sidebar = document.querySelector('[data-sidebar]');
  var backdrop = document.querySelector('[data-sidebar-backdrop]');
  function setSidebar(isOpen) {
    if (!sidebar) return;
    sidebar.classList.toggle('open', isOpen);
    if (backdrop) backdrop.hidden = !isOpen;
    if (sidebarBtn) sidebarBtn.setAttribute('aria-expanded', String(isOpen));
  }
  if (sidebarBtn) sidebarBtn.addEventListener('click', function () { setSidebar(!sidebar.classList.contains('open')); });
  if (backdrop) backdrop.addEventListener('click', function () { setSidebar(false); });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (openDropdown) closeDropdown(true);
    setSidebar(false);
  });

  /* =========================================================
     Flash message & confirm
     ========================================================= */
  document.querySelectorAll('[data-flag]').forEach(function (flag) {
    var close = function () { flag.classList.add('is-leaving'); setTimeout(function () { flag.remove(); }, 200); };
    var btn = flag.querySelector('[data-flag-close]');
    if (btn) btn.addEventListener('click', close);
    setTimeout(close, 5000);
  });

  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    });
  });

  /* =========================================================
     Auto-submit khi đổi lựa chọn
     ========================================================= */
  document.querySelectorAll('select[data-autosubmit]').forEach(function (select) {
    select.addEventListener('change', function () {
      var card = select.closest('.card');
      if (card && select.hasAttribute('data-card-status')) {
        moveCard(card, select.value); // Trên bảng: chuyển thẻ ngay, không tải lại trang.
        return;
      }
      if (select.form.requestSubmit) select.form.requestSubmit(); else select.form.submit();
    });
  });

  /* =========================================================
     Board drag & drop
     ========================================================= */
  var board = document.querySelector('[data-board]');

  function refreshColumns() {
    if (!board) return;
    board.querySelectorAll('.column').forEach(function (column) {
      var body = column.querySelector('[data-dropzone]');
      var count = body.querySelectorAll('.card').length;
      column.querySelector('[data-count]').textContent = count;
      var empty = body.querySelector('[data-empty]');
      if (!count && !empty) {
        empty = document.createElement('p');
        empty.className = 'column-empty';
        empty.setAttribute('data-empty', '');
        empty.textContent = t('board.empty');
        body.appendChild(empty);
      } else if (count && empty) {
        empty.remove();
      }
    });
  }

  function showError(message) {
    var flag = document.createElement('div');
    flag.className = 'flag flag-danger';
    flag.setAttribute('role', 'alert');
    var icon = document.createElement('span');
    icon.className = 'flag-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '!';
    var text = document.createElement('p');
    text.textContent = message;
    flag.appendChild(icon);
    flag.appendChild(text);
    document.querySelector('.content').prepend(flag);
    setTimeout(function () { flag.remove(); }, 5000);
  }

  function setCardSelect(card, status) {
    var select = card.querySelector('[data-card-status]');
    if (!select) return;
    select.value = status;
    if (select.syncCustom) select.syncCustom();
  }

  function updateSummary(fromStatus, status, pastDue) {
    var stat = function (key) { return document.querySelector('[data-stat="' + key + '"]'); };
    var from = stat(fromStatus);
    var to = stat(status);
    if (!from || !to) return;
    from.textContent = Number(from.textContent) - 1;
    to.textContent = Number(to.textContent) + 1;
    if (pastDue) {
      var overdue = stat('overdue');
      var delta = Number(fromStatus === 'COMPLETED') - Number(status === 'COMPLETED');
      var count = Number(overdue.textContent) + delta;
      overdue.textContent = count;
      overdue.parentElement.classList.toggle('summary-danger', count > 0);
    }
    var progress = document.querySelector('.summary .progress');
    var percent = Math.round(Number(stat('COMPLETED').textContent) / Number(stat('total').textContent) * 100);
    progress.title = t('stats.percentDone').replace('{n}', percent);
    progress.querySelector('.progress-bar').style.width = percent + '%';
  }

  function moveCard(card, status, beforeEl) {
    if (!board) return;
    var fromBody = card.parentElement;
    var fromNext = card.nextElementSibling;
    var fromStatus = fromBody.closest('.column').dataset.status;
    if (card.classList.contains('is-saving')) {
      setCardSelect(card, fromStatus);
      return;
    }
    var column = board.querySelector('.column[data-status="' + status + '"]');
    if (!column) return;
    var body = column.querySelector('[data-dropzone]');
    var changed = fromStatus !== status;
    var focused = card.contains(document.activeElement) ? document.activeElement : null;

    if (beforeEl) body.insertBefore(card, beforeEl); else body.appendChild(card);
    if (focused) focused.focus({ preventScroll: true });
    setCardSelect(card, status);
    refreshColumns();
    if (!changed) return;

    card.classList.add('is-saving');
    fetch('/tasks/' + card.dataset.id + '/status?_method=PATCH', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'status=' + encodeURIComponent(status),
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || !data.ok) throw new Error(data.message || t('msg.statusError'));
          if ((card.dataset.repeat !== 'none' && status === 'COMPLETED')
              || (board.dataset.statusFilter && board.dataset.statusFilter !== status)
              || (board.dataset.dueFilter === 'overdue' && status === 'COMPLETED')) {
            window.location.reload();
            return;
          }
          var due = card.querySelector('.due');
          var pastDue = card.dataset.pastDue === 'true';
          if (due) due.classList.toggle('is-overdue', pastDue && status !== 'COMPLETED');
          updateSummary(fromStatus, status, pastDue);
        });
      })
      .catch(function (error) {
        // Hoàn tác khi lưu thất bại.
        fromBody.insertBefore(card, fromNext && fromNext.parentElement === fromBody ? fromNext : null);
        setCardSelect(card, fromStatus);
        refreshColumns();
        showError(error.message || t('msg.statusError'));
      })
      .finally(function () { card.classList.remove('is-saving'); });
  }

  if (board) {
    var dragged = null;

    board.addEventListener('dragstart', function (event) {
      var card = event.target.closest && event.target.closest('.card');
      if (!card || card.classList.contains('is-saving')) {
        event.preventDefault();
        return;
      }
      closeSelect(false);
      dragged = card;
      card.classList.add('is-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', card.dataset.id);
    });

    board.addEventListener('dragend', function () {
      if (dragged) dragged.classList.remove('is-dragging');
      dragged = null;
      board.querySelectorAll('.column.is-over').forEach(function (c) { c.classList.remove('is-over'); });
    });

    var cardAfter = function (body, y) {
      var cards = Array.prototype.filter.call(body.querySelectorAll('.card'), function (c) { return c !== dragged; });
      for (var i = 0; i < cards.length; i += 1) {
        var box = cards[i].getBoundingClientRect();
        if (y < box.top + box.height / 2) return cards[i];
      }
      return null;
    };

    board.querySelectorAll('.column').forEach(function (column) {
      column.addEventListener('dragover', function (event) {
        if (!dragged) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        board.querySelectorAll('.column.is-over').forEach(function (c) { if (c !== column) c.classList.remove('is-over'); });
        column.classList.add('is-over');
      });
      column.addEventListener('dragleave', function (event) {
        if (!column.contains(event.relatedTarget)) column.classList.remove('is-over');
      });
      column.addEventListener('drop', function (event) {
        if (!dragged) return;
        event.preventDefault();
        column.classList.remove('is-over');
        var body = column.querySelector('[data-dropzone]');
        moveCard(dragged, column.dataset.status, cardAfter(body, event.clientY));
      });
    });
  }
})();

(function () {
  const badge = document.querySelector('[data-alert-count]');
  if (!badge) return;
  async function refreshAlerts() {
    try {
      const response = await fetch('/workspace/alerts?count=1');
      if (response.redirected) return;
      const { count } = await response.json();
      if (badge.textContent && Number(badge.textContent) !== count && location.pathname === '/workspace/alerts') {
        location.reload();
        return;
      }
      badge.hidden = !count;
      badge.textContent = count;
    } catch {
      // Thử lại ở lần làm mới tiếp theo.
    }
  }
  refreshAlerts();
  setInterval(refreshAlerts, 60000);

  function countdown(output, seconds) {
    const end = Date.now() + seconds * 1000;
    const title = document.title;
    function renderTime() {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      const time = [Math.floor(left / 60), left % 60].map(n => String(n).padStart(2, '0')).join(':');
      output.textContent = left ? time : output.dataset.done;
      document.title = output.textContent + ' · ' + title;
      if (left) setTimeout(renderTime, 500);
    }
    renderTime();
  }
  const mode = document.querySelector('[data-focus-mode]');
  if (mode) {
    function setFocusMode(enabled) {
      document.body.classList.toggle('focus-mode', enabled);
      mode.textContent = enabled ? mode.dataset.show : mode.dataset.hide;
    }
    mode.addEventListener('click', () => setFocusMode(!document.body.classList.contains('focus-mode')));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') setFocusMode(false);
    });
  }
  const timer = document.querySelector('[data-timer]');
  if (timer) countdown(timer, Number(timer.dataset.timer));
  document.querySelector('[data-break]')?.addEventListener('click', function () {
    this.hidden = true;
    const rest = document.querySelector('[data-rest]');
    rest.hidden = false;
    countdown(rest, 300);
  });
  document.querySelector('[data-import]')?.addEventListener('submit', async function (event) {
    const file = this.querySelector('[data-file]').files[0];
    if (!file) return;
    event.preventDefault();
    const button = this.querySelector('button');
    button.disabled = true;
    try {
      const response = await fetch(this.action, { method:'POST', body:file, headers:{ 'Content-Type':'application/json' } });
      if (response.redirected) location.assign(response.url);
      else window.alert(window.TASKFLOW_I18N.invalid);
    } catch {
      window.alert(window.TASKFLOW_I18N.invalid);
    } finally {
      button.disabled = false;
    }
  });
})();
