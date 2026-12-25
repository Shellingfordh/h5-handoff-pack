const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

function go() {
  const label = `完成 ${$$('button').length}`;
  $('#out').textContent = label;
}
