// Minimal JS for demo interactions (date, realtime orders)
document.addEventListener('DOMContentLoaded',()=>{
  const rtList=document.getElementById('rt-list');
  if(rtList){
    let id=1030;
    setInterval(()=>{
      const li=document.createElement('li');
      li.textContent=`Order #${id} — Mock Item — ASAP`;
      rtList.insertBefore(li,rtList.firstChild);
      if(rtList.children.length>6) rtList.removeChild(rtList.lastChild);
      id++;
    },4500);
  }
});