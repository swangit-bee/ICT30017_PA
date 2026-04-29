document.addEventListener('DOMContentLoaded',()=>{
  // highlight current nav link
  const navLinks=document.querySelectorAll('.sidebar .nav-item');
  const current=location.pathname.split('/').pop();
  navLinks.forEach(a=>{
    const href=a.getAttribute('href');
    if(href && href===current){
      a.classList.add('active');
    }
  });

  // live orders feed
  const live=document.getElementById('live-list');
  if(live){
    let id=3001;
    setInterval(()=>{
      const li=document.createElement('li');
      li.textContent=`Order #${id} — Caffe Latte — ASAP`;
      live.insertBefore(li,live.firstChild);
      if(live.children.length>6) live.removeChild(live.lastChild);
      id++;
    },3500);
  }

  // approval tab switching
  const tabs=document.querySelectorAll('.tab-list .tab');
  const table=document.querySelector('.approval-table tbody');
  if(tabs.length){
    tabs.forEach((t,idx)=>{
      t.addEventListener('click',()=>{
        tabs.forEach(x=>x.classList.remove('active'));
        t.classList.add('active');
        const key=t.textContent.trim().toLowerCase();
        Array.from(table.querySelectorAll('tr')).forEach(row=>{
          const status=row.dataset.status||'pending';
          if(key==='pending') row.style.display = status==='pending' ? '' : 'none';
          if(key==='approved') row.style.display = status==='approved' ? '' : 'none';
          if(key==='rejected') row.style.display = status==='rejected' ? '' : 'none';
        });
      });
    });
  }

  // approval actions (approve / reschedule / reject)
  document.addEventListener('click', e=>{
    const btn=e.target.closest('.icon');
    if(!btn) return;
    const row=btn.closest('tr');
    if(!row) return;
    if(btn.classList.contains('approve')){
      row.dataset.status='approved';
      row.style.opacity=0.7;
      showFlowMessage(`Approved ${row.children[0].textContent}`);
    } else if(btn.classList.contains('reschedule')){
      row.dataset.status='pending';
      showFlowMessage(`Reschedule requested for ${row.children[0].textContent}`);
    } else if(btn.classList.contains('reject')){
      row.dataset.status='rejected';
      row.style.opacity=0.6;
      showFlowMessage(`Rejected ${row.children[0].textContent}`);
    }
  });

  function showFlowMessage(msg){
    const flow=document.querySelector('.flow');
    if(!flow) return;
    const note=document.createElement('div');
    note.className='card';
    note.style.marginTop='8px';
    note.textContent=`${msg} — Notification sent to customer (simulated)`;
    flow.appendChild(note);
    setTimeout(()=>{flow.removeChild(note);},6000);
  }

  // export CSV from report table
  const csvBtn=document.querySelector('.export-row .btn.primary');
  if(csvBtn){
    csvBtn.addEventListener('click',()=>{
      const table=document.querySelector('.report-table');
      if(!table) return;
      const rows=Array.from(table.querySelectorAll('tr'));
      const csv=rows.map(row=>{
        return Array.from(row.querySelectorAll('th,td')).map(cell=>`"${cell.textContent.replace(/"/g,'""')}"`).join(',');
      }).join('\n');
      const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');
      a.href=url;a.download='report.csv';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
    });
  }

  // simple report date filter
  const startInput=document.getElementById('start');
  const endInput=document.getElementById('end');
  if(startInput && endInput){
    [startInput,endInput].forEach(inp=>inp.addEventListener('change',()=>{
      const start=startInput.value;const end=endInput.value;
      const rows=document.querySelectorAll('.report-table tbody tr');
      rows.forEach(r=>{
        const dateCell=r.children[0];
        if(!dateCell) return;
        const d=dateCell.textContent.trim();
        if(!start && !end){r.style.display='';return}
        if(start && d<start) r.style.display='none';
        else if(end && d> end) r.style.display='none';
        else r.style.display='';
      });
    }));
  }

});