(() => {
  const picks = document.querySelector('.picks');
  const buttons = [...picks.children];
  const reset = document.querySelector('#reset');
  const list = document.querySelector('#rows');
  const rows = [...list.children].map(row => ({
    row, name: row.querySelector('a').textContent, cells: [...row.querySelector('.checks').children]
  }));
  function update() {
    const active = buttons.map(b => b.getAttribute('aria-pressed') === 'true');
    const count = active.filter(Boolean).length;
    for (const item of rows) {
      item.score = 0;
      item.cells.forEach((cell, i) => {
        cell.hidden = !active[i];
        if (active[i] && cell.matches('a')) item.score++;
      });
      item.row.querySelector('strong').textContent = item.score + ' / ' + count;
    }
    rows.sort((a,b) => b.score - a.score || a.name.localeCompare(b.name, 'en'));
    let rank = 0;
    rows.forEach(({row,score},i) => {
      if (rows[i-1]?.score !== score) rank = i+1;
      row.querySelector('.rank').textContent = '#' + rank;
      list.append(row);
    });
    document.querySelector('#status').textContent = count + ' of ' + buttons.length +
      ' tasks selected. One point each. Ties share a rank.';
  }
  buttons.forEach(button => button.addEventListener('click', () => {
    const last = picks.querySelectorAll('[aria-pressed="true"]').length === 1;
    const selected = button.getAttribute('aria-pressed') === 'true';
    if (last && selected) {
      document.querySelector('#status').textContent = 'Choose at least one task, or reset to compare all six.';
      return;
    }
    button.setAttribute('aria-pressed', String(!selected));
    update();
  }));
  reset.addEventListener('click', () => {
    buttons.forEach(b => b.setAttribute('aria-pressed','true'));
    update();
  });
  picks.hidden = reset.hidden = false;
  update();
})();
