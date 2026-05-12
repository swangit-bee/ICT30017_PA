// ── M Coffee Admin — Reports JS ──

let currentPeriod = 'daily';
let rptChart;

document.addEventListener('DOMContentLoaded', () => {
  createSidebar('reports');
  setHeaderDate();
  Chart.defaults.color = '#7A9E8A';
  Chart.defaults.borderColor = 'rgba(27,67,50,0.07)';
  Chart.defaults.font.family = "'Inter', sans-serif";
  
  // Load orders from Firebase for potential dynamic reporting
  loadFirebaseData('orders', MOCK.orders, () => {
    setPeriod('daily');
    initMonthlyComparisonChart();
  });
});

// ── Monthly Comparison Chart ──────────────────
function initMonthlyComparisonChart() {
  const ctx = document.getElementById('monthly-compare-chart').getContext('2d');
  new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
      datasets: [
        {
          label: 'This Month (Apr)',
          data: [780, 1050, 940, 1200],
          backgroundColor: 'rgba(27,67,50,0.85)',
          borderRadius: 6,
          borderSkipped: false
        },
        {
          label: 'Last Month (Mar)',
          data: [650, 870, 820, 990],
          backgroundColor: 'rgba(82,183,136,0.55)',
          borderRadius: 6,
          borderSkipped: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: { usePointStyle: true, pointStyle: 'rectRounded', padding: 16, color: '#3A5C47', font: { size: 12 } }
        },
        tooltip: { backgroundColor: '#fff', borderColor: 'rgba(27,67,50,0.2)', borderWidth: 1, titleColor: '#132218', bodyColor: '#3A5C47', callbacks: { label: c => ' RM ' + c.parsed.y.toFixed(2) } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#7A9E8A' } },
        y: { grid: { color: 'rgba(27,67,50,0.06)' }, ticks: { color: '#7A9E8A', callback: v => 'RM ' + v } }
      }
    }
  });
}

// ── Period Data Maps ──
const periodConfig = {
  daily:   { label: 'Today — ' + new Date().toLocaleDateString('en-MY',{day:'numeric',month:'long',year:'numeric'}), labels: MOCK.revenueByDay.labels.slice(-1), data: MOCK.revenueByDay.data.slice(-1) },
  weekly:  { label: 'This Week', labels: MOCK.revenueByDay.labels, data: MOCK.revenueByDay.data },
  monthly: { label: 'This Month', labels: ['Week 1','Week 2','Week 3','Week 4'], data: [780, 1050, 940, 1200] }
};

function setPeriod(period) {
  currentPeriod = period;
  document.querySelectorAll('.tab-btn').forEach((b, i) => {
    b.classList.toggle('active', ['daily','weekly','monthly'][i] === period);
  });
  const cfg = periodConfig[period];
  document.getElementById('report-period-label').textContent = cfg.label;
  updateKPIs(period);
  renderRevenueChart(cfg);
  renderPeakBars();
  renderSalesByItem();
  renderOrderHistory();
}

// ── KPIs ──────────────────────────────────────
function updateKPIs(period) {
  const orders = MOCK.orders;
  const totalRev = orders.reduce((s,o) => s + o.total, 0);
  const avg = totalRev / orders.length;
  // Popular item from order items
  const itemCount = {};
  orders.forEach(o => o.items.forEach(i => { itemCount[i.name] = (itemCount[i.name]||0) + i.qty; }));
  const topItem = Object.entries(itemCount).sort((a,b) => b[1]-a[1])[0][0].split(' ').slice(0,2).join(' ');

  const multiplier = period === 'monthly' ? 4 : period === 'weekly' ? 7 : 1;
  document.getElementById('rpt-total-revenue').textContent = formatRM(totalRev * multiplier / 7);
  document.getElementById('rpt-total-orders').textContent  = Math.round(orders.length * multiplier / 7);
  document.getElementById('rpt-avg-order').textContent     = formatRM(avg);
  document.getElementById('rpt-top-item').textContent      = topItem;
}

// ── Revenue Chart ─────────────────────────────
function renderRevenueChart(cfg) {
  const ctx = document.getElementById('rpt-revenue-chart').getContext('2d');
  const gradient = ctx.createLinearGradient(0,0,0,180);
  gradient.addColorStop(0,'rgba(82,183,136,0.3)');
  gradient.addColorStop(1,'rgba(82,183,136,0)');
  if (rptChart) rptChart.destroy();
  rptChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: cfg.labels,
      datasets: [{ label:'Revenue (RM)', data: cfg.data, fill:true, backgroundColor:gradient, borderColor:'#2D6A4F', borderWidth:2.5, pointBackgroundColor:'#2D6A4F', pointRadius:4, tension:0.4 }]
    },
    options: { responsive:true, maintainAspectRatio:false, plugins:{ legend:{display:false}, tooltip:{ backgroundColor:'#fff', borderColor:'rgba(27,67,50,0.2)', borderWidth:1, titleColor:'#132218', bodyColor:'#3A5C47', callbacks:{label:c=>' RM '+c.parsed.y.toFixed(2)} } }, scales:{ x:{grid:{color:'rgba(27,67,50,0.06)'},ticks:{color:'#7A9E8A'}}, y:{grid:{color:'rgba(27,67,50,0.06)'},ticks:{color:'#7A9E8A',callback:v=>'RM '+v}} } }
  });
}

// ── Peak Hours ────────────────────────────────
function renderPeakBars() {
  const data = MOCK.revenueByHour.data;
  const max = Math.max(...data);
  const labels = MOCK.revenueByHour.labels;
  const container = document.getElementById('peak-bars');
  container.innerHTML = data.map((v, i) => {
    const h = Math.round((v / max) * 100);
    const isBest = v === max;
    return `
      <div class="peak-bar-wrap" title="${labels[i]}: ${v} orders">
        ${isBest ? '<span class="best-tag">PEAK</span>' : '<span style="height:16px;display:block;"></span>'}
        <div class="peak-bar" style="height:${h}px;${isBest?'background:var(--green-accent);':''}"></div>
        <span class="peak-label">${labels[i].replace('am','').replace('pm','')}</span>
      </div>`;
  }).join('');
}

// ── Sales by Item ─────────────────────────────
function renderSalesByItem() {
  const itemMap = {};
  MOCK.orders.forEach(o => o.items.forEach(i => {
    if (!itemMap[i.name]) itemMap[i.name] = { qty: 0, revenue: 0, category: '' };
    itemMap[i.name].qty     += i.qty;
    itemMap[i.name].revenue += i.price * i.qty;
    const menuItem = MOCK.menuItems.find(m => m.name === i.name);
    if (menuItem) itemMap[i.name].category = menuItem.category;
  }));
  const totalRev = Object.values(itemMap).reduce((s,i) => s+i.revenue, 0);
  const sorted = Object.entries(itemMap).sort((a,b) => b[1].revenue - a[1].revenue);
  document.getElementById('sales-by-item-tbody').innerHTML = sorted.map(([name, d], idx) => {
    const share = ((d.revenue / totalRev) * 100).toFixed(1);
    const barW = Math.round((d.revenue/totalRev)*100);
    return `<tr>
      <td style="color:var(--text-muted);font-size:0.8rem;">${idx+1}</td>
      <td style="font-weight:700;color:var(--text-primary);">${name}</td>
      <td><span class="badge badge-muted">${d.category}</span></td>
      <td>${d.qty}</td>
      <td style="color:var(--green-accent);font-weight:700;">${formatRM(d.revenue)}</td>
      <td style="min-width:120px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <div style="flex:1;height:6px;background:var(--surface-3);border-radius:3px;overflow:hidden;">
            <div style="width:${barW}%;height:100%;background:var(--green-accent);border-radius:3px;"></div>
          </div>
          <span style="font-size:0.75rem;color:var(--text-muted);width:36px;text-align:right;">${share}%</span>
        </div>
      </td>
    </tr>`;
  }).join('');
}

// ── Order History ─────────────────────────────
function renderOrderHistory() {
  const orders = MOCK.orders;
  document.getElementById('order-history-count').textContent = `${orders.length} records`;
  const statusMap = { pending:'badge-warning', approved:'badge-success', rejected:'badge-danger', completed:'badge-info' };
  document.getElementById('order-history-tbody').innerHTML = orders.map(o => {
    const items = o.items.map(i=>`${i.name} ×${i.qty}`).join(', ');
    return `<tr>
      <td style="font-family:monospace;color:var(--green-accent);font-weight:700;">${o.id}</td>
      <td>${o.customerName}</td>
      <td style="font-size:0.8rem;color:var(--text-muted);">${o.phone}</td>
      <td style="max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${items}</td>
      <td><span class="badge ${o.type==='scheduled'?'badge-info':'badge-muted'}">${o.type==='scheduled'?'Scheduled':'ASAP'}</span></td>
      <td style="color:var(--green-accent);font-weight:700;">${formatRM(o.total)}</td>
      <td>${formatDate(o.orderDate)}</td>
      <td><span class="badge ${statusMap[o.status]||'badge-muted'}" style="font-size:0.68rem;">${o.status}</span></td>
    </tr>`;
  }).join('');
}

// ── Export CSV ────────────────────────────────
function exportCSV() {
  const orders = MOCK.orders;
  const headers = ['Order ID','Customer','Phone','Items','Type','Total (RM)','Date','Status'];
  const rows = orders.map(o => [
    o.id,
    o.customerName,
    o.phone,
    o.items.map(i=>`${i.name} x${i.qty}`).join('; '),
    o.type,
    o.total.toFixed(2),
    o.orderDate,
    o.status
  ]);
  const csvContent = [headers, ...rows].map(r => r.map(v => `"${v}"`).join(',')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `mcoffee_report_${currentPeriod}_${new Date().toISOString().slice(0,10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast('CSV report downloaded!', 'success');
}

// ── Export PDF ────────────────────────────────
function exportPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation:'landscape' });

  // Header
  doc.setFillColor(11,26,18);
  doc.rect(0,0,297,30,'F');
  doc.setTextColor(82,183,136);
  doc.setFontSize(18);
  doc.setFont('helvetica','bold');
  doc.text('M Coffee — Sales Report', 14, 12);
  doc.setFontSize(10);
  doc.setTextColor(157,191,168);
  doc.text(`Period: ${periodConfig[currentPeriod].label}   |   Generated: ${new Date().toLocaleDateString('en-MY')}`, 14, 22);

  // Summary box
  const totalRev = MOCK.orders.reduce((s,o)=>s+o.total,0);
  doc.setFontSize(11);
  doc.setTextColor(235,244,238);
  doc.text(`Total Revenue: RM ${totalRev.toFixed(2)}   |   Total Orders: ${MOCK.orders.length}   |   Avg Order: RM ${(totalRev/MOCK.orders.length).toFixed(2)}`, 14, 40);

  // Order history table
  const orders = MOCK.orders;
  doc.autoTable({
    startY: 48,
    head: [['Order ID','Customer','Phone','Items','Type','Total (RM)','Date','Status']],
    body: orders.map(o => [
      o.id, o.customerName, o.phone,
      o.items.map(i=>`${i.name} x${i.qty}`).join(', '),
      o.type, 'RM '+o.total.toFixed(2), o.orderDate, o.status
    ]),
    styles: { fontSize:8, textColor:[157,191,168], fillColor:[22,43,30] },
    headStyles: { fillColor:[27,67,50], textColor:[82,183,136], fontStyle:'bold' },
    alternateRowStyles: { fillColor:[28,51,38] },
    theme: 'grid'
  });

  doc.save(`mcoffee_report_${currentPeriod}_${new Date().toISOString().slice(0,10)}.pdf`);
  showToast('PDF report downloaded!', 'success');
}
