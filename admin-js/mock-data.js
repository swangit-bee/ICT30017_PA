// ── M Coffee Admin — Shared Mock Data ──

const MOCK = {

  // ── Menu Items ──────────────────────────────
  menuItems: [
    { id: 'M001', name: 'Buttermelt Latte (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Buttermelt Latte', image: '☕', available: true },
    { id: 'M002', name: 'Buttermelt Latte (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Buttermelt Latte', image: '🧊', available: true },
    { id: 'M003', name: 'Coconut Latte (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Coconut Latte', image: '☕', available: true },
    { id: 'M004', name: 'Coconut Latte (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Coconut Latte', image: '🧊', available: true },
    { id: 'M005', name: 'Banana Latte (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Banana Latte', image: '☕', available: true },
    { id: 'M006', name: 'Banana Latte (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Banana Latte', image: '🧊', available: true },
    { id: 'M007', name: 'Pear-cano (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Pear-cano', image: '☕', available: true },
    { id: 'M008', name: 'Pear-cano (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Pear-cano', image: '🧊', available: true },
    { id: 'M009', name: 'Americano (Hot)', category: 'Coffee', price: 9.90, description: 'Hot Americano', image: '☕', available: true },
    { id: 'M010', name: 'Americano (Iced)', category: 'Coffee', price: 10.90, description: 'Iced Americano', image: '🧊', available: true },
    { id: 'M011', name: 'Cappuccino (Hot)', category: 'Coffee', price: 9.90, description: 'Hot Cappuccino', image: '☕', available: true },
    { id: 'M012', name: 'Cappuccino (Iced)', category: 'Coffee', price: 10.90, description: 'Iced Cappuccino', image: '🧊', available: true },
    { id: 'M013', name: 'Caramello Cappuccino (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Caramello Cappuccino', image: '☕', available: true },
    { id: 'M014', name: 'Caramello Cappuccino (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Caramello Cappuccino', image: '🧊', available: true },
    { id: 'M015', name: 'Hazelnut Cappuccino (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Hazelnut Cappuccino', image: '☕', available: true },
    { id: 'M016', name: 'Hazelnut Cappuccino (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Hazelnut Cappuccino', image: '🧊', available: true },
    { id: 'M017', name: 'Salted Caramello Cappuccino (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Salted Caramello Cappuccino', image: '☕', available: true },
    { id: 'M018', name: 'Salted Caramello Cappuccino (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Salted Caramello Cappuccino', image: '🧊', available: true },
    { id: 'M019', name: 'Caffe Latte (Hot)', category: 'Coffee', price: 9.90, description: 'Hot Caffe Latte', image: '☕', available: true },
    { id: 'M020', name: 'Caffe Latte (Iced)', category: 'Coffee', price: 10.90, description: 'Iced Caffe Latte', image: '🧊', available: true },
    { id: 'M021', name: 'Caramello Latte (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Caramello Latte', image: '☕', available: true },
    { id: 'M022', name: 'Caramello Latte (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Caramello Latte', image: '🧊', available: true },
    { id: 'M023', name: 'Hazelnut Latte (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Hazelnut Latte', image: '☕', available: true },
    { id: 'M024', name: 'Hazelnut Latte (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Hazelnut Latte', image: '🧊', available: true },
    { id: 'M025', name: 'Salted Caramello Latte (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Salted Caramello Latte', image: '☕', available: true },
    { id: 'M026', name: 'Salted Caramello Latte (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Salted Caramello Latte', image: '🧊', available: true },
    { id: 'M027', name: 'Caffe Mochaccino (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Caffe Mochaccino', image: '☕', available: true },
    { id: 'M028', name: 'Caffe Mochaccino (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Caffe Mochaccino', image: '🧊', available: true },
    { id: 'M029', name: 'White Mochaccino (Hot)', category: 'Coffee', price: 11.00, description: 'Hot White Mochaccino', image: '☕', available: true },
    { id: 'M030', name: 'White Mochaccino (Iced)', category: 'Coffee', price: 11.90, description: 'Iced White Mochaccino', image: '🧊', available: true },
    { id: 'M031', name: 'Mochaccino (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Mochaccino', image: '☕', available: true },
    { id: 'M032', name: 'Mochaccino (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Mochaccino', image: '🧊', available: true },
    { id: 'M033', name: 'Vanilla Latte (Hot)', category: 'Coffee', price: 11.00, description: 'Hot Vanilla Latte', image: '☕', available: true },
    { id: 'M034', name: 'Vanilla Latte (Iced)', category: 'Coffee', price: 11.90, description: 'Iced Vanilla Latte', image: '🧊', available: true },
    { id: 'M035', name: 'Caffe Matcha Latte (Hot)', category: 'Coffee', price: 10.50, description: 'Hot Caffe Matcha Latte', image: '☕', available: true },
    { id: 'M036', name: 'Caffe Matcha Latte (Iced)', category: 'Coffee', price: 12.50, description: 'Iced Caffe Matcha Latte', image: '🧊', available: true },

    { id: 'M037', name: 'Chocolate (Hot)', category: 'Non-Coffee', price: 9.90, description: 'Hot Chocolate', image: '🍫', available: true },
    { id: 'M038', name: 'Chocolate (Iced)', category: 'Non-Coffee', price: 10.90, description: 'Iced Chocolate', image: '🧊', available: true },
    { id: 'M039', name: 'Vanilla (Hot)', category: 'Non-Coffee', price: 9.90, description: 'Hot Vanilla', image: '🥛', available: true },
    { id: 'M040', name: 'Vanilla (Iced)', category: 'Non-Coffee', price: 11.90, description: 'Iced Vanilla', image: '🧊', available: true },
    { id: 'M041', name: 'Caramello Vanilla (Hot)', category: 'Non-Coffee', price: 11.00, description: 'Hot Caramello Vanilla', image: '🥛', available: true },
    { id: 'M042', name: 'Caramello Vanilla (Iced)', category: 'Non-Coffee', price: 11.90, description: 'Iced Caramello Vanilla', image: '🧊', available: true },
    { id: 'M043', name: 'Vanilla Chocolate (Hot)', category: 'Non-Coffee', price: 11.00, description: 'Hot Vanilla Chocolate', image: '🍫', available: true },
    { id: 'M044', name: 'Vanilla Chocolate (Iced)', category: 'Non-Coffee', price: 11.90, description: 'Iced Vanilla Chocolate', image: '🧊', available: true },
    { id: 'M045', name: 'Caramello Chocolate (Hot)', category: 'Non-Coffee', price: 11.00, description: 'Hot Caramello Chocolate', image: '🍫', available: true },
    { id: 'M046', name: 'Caramello Chocolate (Iced)', category: 'Non-Coffee', price: 11.90, description: 'Iced Caramello Chocolate', image: '🧊', available: true },
    { id: 'M047', name: 'Hazelnut Chocolate (Hot)', category: 'Non-Coffee', price: 11.00, description: 'Hot Hazelnut Chocolate', image: '🍫', available: true },
    { id: 'M048', name: 'Hazelnut Chocolate (Iced)', category: 'Non-Coffee', price: 11.90, description: 'Iced Hazelnut Chocolate', image: '🧊', available: true },
    { id: 'M049', name: 'Salted Caramello Chocolate (Hot)', category: 'Non-Coffee', price: 11.00, description: 'Hot Salted Caramello Chocolate', image: '🍫', available: true },
    { id: 'M050', name: 'Salted Caramello Chocolate (Iced)', category: 'Non-Coffee', price: 11.90, description: 'Iced Salted Caramello Chocolate', image: '🧊', available: true },

    { id: 'M051', name: 'Matcha Latte (Hot)', category: 'Tea', price: 10.00, description: 'Hot Matcha Latte', image: '🍵', available: true },
    { id: 'M052', name: 'Matcha Latte (Iced)', category: 'Tea', price: 11.90, description: 'Iced Matcha Latte', image: '🧊', available: true },
    { id: 'M053', name: 'Teh Tarik Kaww (Hot)', category: 'Tea', price: 8.90, description: 'Hot Teh Tarik Kaww', image: '🍵', available: true },
    { id: 'M054', name: 'Teh Tarik Kaww (Iced)', category: 'Tea', price: 10.90, description: 'Iced Teh Tarik Kaww', image: '🧊', available: true },
    { id: 'M055', name: 'Fresh Lemon Tea (Hot)', category: 'Tea', price: 8.00, description: 'Hot Fresh Lemon Tea', image: '🍵', available: true },
    { id: 'M056', name: 'Fresh Lemon Tea (Iced)', category: 'Tea', price: 9.90, description: 'Iced Fresh Lemon Tea', image: '🧊', available: true },
    { id: 'M057', name: 'Fresh Apple Tea (Hot)', category: 'Tea', price: 8.00, description: 'Hot Fresh Apple Tea', image: '🍵', available: true },
    { id: 'M058', name: 'Fresh Apple Tea (Iced)', category: 'Tea', price: 9.90, description: 'Iced Fresh Apple Tea', image: '🧊', available: true },

    { id: 'M059', name: 'Teh Tarik Kaww', category: 'Ice Blended', price: 11.90, description: 'Ice Blended Teh Tarik Kaww', image: '🥤', available: true },
    { id: 'M060', name: 'Banana Chocolate Chip', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Banana Chocolate Chip', image: '🥤', available: true },
    { id: 'M061', name: 'Cappuccino', category: 'Ice Blended', price: 11.90, description: 'Ice Blended Cappuccino', image: '🥤', available: true },
    { id: 'M062', name: 'Mochaccino', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Mochaccino', image: '🥤', available: true },
    { id: 'M063', name: 'White Mochaccino', category: 'Ice Blended', price: 12.50, description: 'Ice Blended White Mochaccino', image: '🥤', available: true },
    { id: 'M064', name: 'Hazelnut Cappuccino', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Hazelnut Cappuccino', image: '🥤', available: true },
    { id: 'M065', name: 'Caramello Cappuccino', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Caramello Cappuccino', image: '🥤', available: true },
    { id: 'M066', name: 'Salted Caramello Cappuccino', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Salted Caramello Cappuccino', image: '🥤', available: true },
    { id: 'M067', name: 'Vanilla', category: 'Ice Blended', price: 11.90, description: 'Ice Blended Vanilla', image: '🥤', available: true },
    { id: 'M068', name: 'Caramello Vanilla', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Caramello Vanilla', image: '🥤', available: true },
    { id: 'M069', name: 'Chocolate', category: 'Ice Blended', price: 11.90, description: 'Ice Blended Chocolate', image: '🥤', available: true },
    { id: 'M070', name: 'Double Chocolate Chip', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Double Chocolate Chip', image: '🥤', available: true },
    { id: 'M071', name: 'Caramello Chocolate', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Caramello Chocolate', image: '🥤', available: true },
    { id: 'M072', name: 'Hazelnut Chocolate', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Hazelnut Chocolate', image: '🥤', available: true },
    { id: 'M073', name: 'Salted Caramello Chocolate', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Salted Caramello Chocolate', image: '🥤', available: true },
    { id: 'M074', name: 'Matcha Latte', category: 'Ice Blended', price: 11.90, description: 'Ice Blended Matcha Latte', image: '🥤', available: true },
    { id: 'M075', name: 'Hazelnut Matcha', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Hazelnut Matcha', image: '🥤', available: true },
    { id: 'M076', name: 'Matcha Chop Chip', category: 'Ice Blended', price: 12.50, description: 'Ice Blended Matcha Chop Chip', image: '🥤', available: true },
    { id: 'M077', name: 'Fresh Apple Tea', category: 'Ice Blended', price: 10.50, description: 'Ice Blended Fresh Apple Tea', image: '🥤', available: true },
    { id: 'M078', name: 'Fresh Lemon Tea', category: 'Ice Blended', price: 10.50, description: 'Ice Blended Fresh Lemon Tea', image: '🥤', available: true },

    { id: 'M079', name: 'Kiwi', category: 'Smoothies', price: 7.90, description: 'Kiwi Smoothie', image: '🥝', available: true },
    { id: 'M080', name: 'Mango', category: 'Smoothies', price: 7.90, description: 'Mango Smoothie', image: '🥭', available: true },
    { id: 'M081', name: 'Strawberry', category: 'Smoothies', price: 7.90, description: 'Strawberry Smoothie', image: '🍓', available: true },
    { id: 'M082', name: 'Lemonade', category: 'Smoothies', price: 7.90, description: 'Lemonade Smoothie', image: '🍋', available: true },
    { id: 'M083', name: 'Orange', category: 'Smoothies', price: 7.90, description: 'Orange Smoothie', image: '🍊', available: true },

    { id: 'M084', name: 'Fresh Milk', category: 'Add On', price: 2.00, description: 'Add Fresh Milk', image: '🥛', available: true },
    { id: 'M085', name: 'Oatmilk', category: 'Add On', price: 2.00, description: 'Add Oatmilk', image: '🌾', available: true },
    { id: 'M086', name: 'Coconut Milk', category: 'Add On', price: 2.00, description: 'Add Coconut Milk', image: '🥥', available: true },
    { id: 'M087', name: 'Choco chip', category: 'Add On', price: 2.00, description: 'Add Choco chip', image: '🍫', available: true },
    { id: 'M088', name: 'Sauce / syrup', category: 'Add On', price: 2.00, description: 'Add Sauce / syrup', image: '🍯', available: true },
    { id: 'M089', name: 'Coffee shot', category: 'Add On', price: 2.50, description: 'Add Coffee shot', image: '☕', available: true },
    { id: 'M090', name: 'Whipping Cream', category: 'Add On', price: 2.50, description: 'Add Whipping Cream', image: '🍦', available: true },

    { id: 'M091', name: 'Iced Mango Matcha', category: 'Special', price: 13.90, description: 'Mango Strawberry Matcha', image: '🥭', available: true },
    { id: 'M092', name: 'Iced Strawberry Matcha', category: 'Special', price: 13.90, description: 'Mango Strawberry Matcha', image: '🍓', available: true },

    { id: 'M093', name: 'Iced Pear Latte', category: 'New Drinks', price: 11.90, description: 'New Drinks Alert!', image: '🍐', available: true },
    { id: 'M094', name: 'Iced Banana Teh Tarik', category: 'New Drinks', price: 11.90, description: 'New Drinks Alert!', image: '🍌', available: true },
    { id: 'M095', name: 'Iced Banana Chocolate', category: 'New Drinks', price: 11.90, description: 'New Drinks Alert!', image: '🍌', available: true },
  ],

  // ── Orders ──────────────────────────────────
  orders: [
    { id: 'ORD-001', customerName: 'Ahmad Razif',    phone: '0123456789', items: [{name:'Caramel Latte',qty:2,price:8.50},{name:'Butter Croissant',qty:1,price:5.50}], total: 22.50, type: 'scheduled', scheduledTime: '2026-05-02T10:00', status: 'pending',  orderDate: '2026-04-30', note: '' },
    { id: 'ORD-002', customerName: 'Nurul Aqilah',   phone: '0134567890', items: [{name:'Iced Matcha Latte',qty:1,price:10.50}],                                         total: 10.50, type: 'scheduled', scheduledTime: '2026-05-03T14:30', status: 'pending',  orderDate: '2026-04-30', note: '' },
    { id: 'ORD-003', customerName: 'Hafizuddin',     phone: '0145678901', items: [{name:'Cold Brew',qty:2,price:9.00},{name:'Banana Bread',qty:2,price:6.50}],           total: 31.00, type: 'scheduled', scheduledTime: '2026-05-01T09:00', status: 'approved', orderDate: '2026-04-29', note: '' },
    { id: 'ORD-004', customerName: 'Siti Mariam',    phone: '0156789012', items: [{name:'Matcha Latte',qty:1,price:9.00},{name:'Blueberry Muffin',qty:2,price:6.00}],    total: 21.00, type: 'asap',      scheduledTime: null,              status: 'completed',orderDate: '2026-04-30', note: '' },
    { id: 'ORD-005', customerName: 'Irfan Hakim',    phone: '0167890123', items: [{name:'Classic Espresso',qty:1,price:5.00}],                                           total: 5.00,  type: 'asap',      scheduledTime: null,              status: 'completed',orderDate: '2026-04-30', note: '' },
    { id: 'ORD-006', customerName: 'Wan Nur Fatin',  phone: '0178901234', items: [{name:'Iced Caramel Macchiato',qty:2,price:10.00},{name:'Butter Croissant',qty:1,price:5.50}], total: 25.50, type: 'scheduled', scheduledTime: '2026-05-04T11:00', status: 'rejected', orderDate: '2026-04-28', note: 'Fully booked that slot' },
    { id: 'ORD-007', customerName: 'Danial Ariff',   phone: '0189012345', items: [{name:'Americano',qty:1,price:6.00},{name:'Banana Bread',qty:1,price:6.50}],           total: 12.50, type: 'asap',      scheduledTime: null,              status: 'completed',orderDate: '2026-04-29', note: '' },
    { id: 'ORD-008', customerName: 'Khairul Amin',   phone: '0190123456', items: [{name:'Iced Chocolate',qty:3,price:8.50}],                                             total: 25.50, type: 'scheduled', scheduledTime: '2026-05-05T15:00', status: 'pending',  orderDate: '2026-04-30', note: '' },
    { id: 'ORD-009', customerName: 'Syazwani Azhar', phone: '0112345678', items: [{name:'Caramel Latte',qty:1,price:8.50},{name:'Mango Smoothie',qty:1,price:9.50}],     total: 18.00, type: 'asap',      scheduledTime: null,              status: 'completed',orderDate: '2026-04-30', note: '' },
    { id: 'ORD-010', customerName: 'Amirul Hakimi',  phone: '0123987654', items: [{name:'Cold Brew',qty:2,price:9.00}],                                                  total: 18.00, type: 'scheduled', scheduledTime: '2026-05-02T13:00', status: 'pending',  orderDate: '2026-04-30', note: '' },
  ],

  // ── Staff ────────────────────────────────────
  staff: [
    { id: 'ST001', fullName: 'Nurul Ain Binti Rosli',    email: 'ain.rosli@mcoffee.com',     phone: '0123456781', role: 'Barista',       status: 'approved',  joinDate: '2026-01-10' },
    { id: 'ST002', fullName: 'Muhammad Farhan Bin Azmi', email: 'farhan.azmi@mcoffee.com',   phone: '0134567892', role: 'Cashier',       status: 'approved',  joinDate: '2026-01-15' },
    { id: 'ST003', fullName: 'Siti Hawa Binti Kamal',    email: 'hawa.kamal@mcoffee.com',    phone: '0145678903', role: 'Barista',       status: 'pending',   joinDate: '2026-04-28' },
    { id: 'ST004', fullName: 'Zulaikha Binti Zainudin',  email: 'zulaikha.z@mcoffee.com',    phone: '0156789014', role: 'Floor Staff',   status: 'approved',  joinDate: '2026-02-01' },
    { id: 'ST005', fullName: 'Hazwan Bin Idris',         email: 'hazwan.idris@mcoffee.com',  phone: '0167890125', role: 'Barista',       status: 'pending',   joinDate: '2026-04-29' },
    { id: 'ST006', fullName: 'Amirah Binti Sulaiman',    email: 'amirah.s@mcoffee.com',      phone: '0178901236', role: 'Floor Staff',   status: 'suspended', joinDate: '2026-01-20' },
  ],

  // ── Revenue by Day (last 7 days) ────────────
  revenueByDay: {
    labels: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
    data:   [185, 210, 170, 260, 310, 420, 390]
  },

  // ── Revenue by Hour (today) ──────────────────
  revenueByHour: {
    labels: ['8am','9am','10am','11am','12pm','1pm','2pm','3pm','4pm','5pm','6pm'],
    data:   [20, 45, 65, 90, 120, 110, 80, 60, 75, 85, 50]
  },

  // ── Popular Items ────────────────────────────
  popularItems: {
    labels: ['Caramel Latte','Iced Matcha Latte','Cold Brew','Iced Caramel Mac.','Cappuccino'],
    data:   [42, 38, 35, 30, 26]
  },

  // ── Order Types ──────────────────────────────
  orderTypes: { scheduled: 38, asap: 62 },

  // ── Summary ──────────────────────────────────
  summary: {
    revenueToday:   'RM 800.50',
    ordersToday:    47,
    avgWaitMinutes: 12,
    pendingApprovals: 4
  }
};
