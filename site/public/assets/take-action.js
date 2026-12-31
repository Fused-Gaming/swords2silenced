const b=[...document.querySelectorAll('[data-tab]')],p=[...document.querySelectorAll('[data-pane]')];
const show=i=>{b.forEach((e,j)=>{const on=i===j;e.setAttribute('aria-pressed',on);e.style.background=on?'#0D0D0D':'#FFFFFF';e.style.color=on?'#FFFFFF':'#0D0D0D'});p.forEach((e,j)=>e.hidden=i!==j)};
b.forEach((e,i)=>e.addEventListener('click',()=>show(i)));show(0);