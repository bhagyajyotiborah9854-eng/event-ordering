const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    const initialData = {
      adminPassword: 'ChangeThis123!',
      outlets: [
        { id: 'out-1', name: 'Chai & Snacks Counter', username: 'chai', password: '123' },
        { id: 'out-2', name: 'Biryani & Grill House', username: 'biryani', password: '123' }
      ],
      menu: [
        { id: 'm-1', outletId: 'out-1', name: 'Masala Chai', price: 30, available: true },
        { id: 'm-2', outletId: 'out-1', name: 'Veg Puff (2 pcs)', price: 60, available: true },
        { id: 'm-3', outletId: 'out-2', name: 'Chicken Dum Biryani', price: 220, available: true },
        { id: 'm-4', outletId: 'out-2', name: 'Paneer Tikka Roll', price: 140, available: true }
      ],
      orders: [],
      tokenCounter: 100
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2));
  }
  const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  parsed.outlets = parsed.outlets || [];
  parsed.menu = parsed.menu || [];
  parsed.orders = parsed.orders || [];
  parsed.tokenCounter = parsed.tokenCounter || 100;
  return parsed;
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

// Guest Menu & Outlets
app.get('/api/storefront', (req, res) => {
  const data = loadData();
  const outlets = data.outlets.map(({ id, name }) => ({ id, name }));
  const menu = data.menu.filter(m => m.available !== false);
  res.json({ outlets, menu });
});

// Place Order
app.post('/api/orders', (req, res) => {
  const { guestName, guestPhone, tableOrNote, items } = req.body;
  if (!guestName || !items || !items.length) {
    return res.status(400).json({ error: 'Name aur kam se kam 1 item zaroori hai.' });
  }

  const data = loadData();
  const groupedByOutlet = {};
  items.forEach(item => {
    if (!groupedByOutlet[item.outletId]) groupedByOutlet[item.outletId] = [];
    groupedByOutlet[item.outletId].push(item);
  });

  const createdOrders = [];
  Object.keys(groupedByOutlet).forEach(outletId => {
    data.tokenCounter += 1;
    const outletItems = groupedByOutlet[outletId];
    const total = outletItems.reduce((sum, i) => sum + i.price * i.qty, 0);
    const outlet = data.outlets.find(o => o.id === outletId);

    const newOrder = {
      id: 'ORD-' + Date.now() + '-' + Math.floor(Math.random() * 100),
      token: '#' + data.tokenCounter,
      outletId,
      outletName: outlet ? outlet.name : 'Outlet',
      guestName,
      guestPhone: guestPhone || '-',
      tableOrNote: tableOrNote || 'Counter Pickup',
      items: outletItems,
      total,
      paymentStatus: 'Pending',
      orderStatus: 'New',
      createdAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
    };
    data.orders.unshift(newOrder);
    createdOrders.push(newOrder);
  });

  saveData(data);
  res.json({ success: true, orders: createdOrders });
});

// Login
app.post('/api/login', (req, res) => {
  const { role, username, password } = req.body;
  const data = loadData();

  if (role === 'admin') {
    if (username === 'admin' && password === data.adminPassword) {
      return res.json({ success: true, role: 'admin' });
    }
    return res.status(401).json({ error: 'Invalid Admin password' });
  }

  if (role === 'outlet') {
    const outlet = data.outlets.find(o => o.username === username && o.password === password);
    if (outlet) {
      return res.json({ success: true, role: 'outlet', outlet: { id: outlet.id, name: outlet.name } });
    }
    return res.status(401).json({ error: 'Invalid Outlet username or password' });
  }

  res.status(400).json({ error: 'Invalid role' });
});

// Get Orders
app.get('/api/orders', (req, res) => {
  const { outletId } = req.query;
  const data = loadData();
  let orders = data.orders;
  if (outletId) orders = orders.filter(o => o.outletId === outletId);
  res.json(orders);
});

// Update Order
app.patch('/api/orders/:id', (req, res) => {
  const { orderStatus, paymentStatus } = req.body;
  const data = loadData();
  const order = data.orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  if (orderStatus) order.orderStatus = orderStatus;
  if (paymentStatus) order.paymentStatus = paymentStatus;
  saveData(data);
  res.json({ success: true, order });
});

// Admin State
app.get('/api/admin/state', (req, res) => {
  const data = loadData();
  res.json({
    outlets: data.outlets,
    menu: data.menu
  });
});

// Admin: Add Outlet
app.post('/api/admin/outlets', (req, res) => {
  const { name, username, password } = req.body;
  if (!name || !username || !password) {
    return res.status(400).json({ error: 'Outlet name, username aur password sab bharein.' });
  }
  const data = loadData();
  const newOutlet = {
    id: 'out-' + Date.now(),
    name: name.trim(),
    username: username.trim(),
    password: password.trim()
  };
  data.outlets.push(newOutlet);
  saveData(data);
  res.json({ success: true, outlet: newOutlet });
});

// Admin: Remove Outlet
app.delete('/api/admin/outlets/:id', (req, res) => {
  const outletId = req.params.id;
  const data = loadData();
  data.outlets = data.outlets.filter(o => o.id !== outletId);
  data.menu = data.menu.filter(m => m.outletId !== outletId);
  saveData(data);
  res.json({ success: true });
});

// Admin: Add Menu Item
app.post('/api/admin/menu', (req, res) => {
  const { outletId, name, price } = req.body;
  if (!outletId || !name || !price) {
    return res.status(400).json({ error: 'Outlet, item name aur price sab bharein.' });
  }
  const data = loadData();
  const item = {
    id: 'm-' + Date.now(),
    outletId,
    name: name.trim(),
    price: Number(price),
    available: true
  };
  data.menu.push(item);
  saveData(data);
  res.json({ success: true, item });
});

// Admin: Delete Menu Item
app.delete('/api/admin/menu/:id', (req, res) => {
  const data = loadData();
  data.menu = data.menu.filter(m => m.id !== req.params.id);
  saveData(data);
  res.json({ success: true });
});

// Admin: Clear All Orders (Reset Tokens)
app.post('/api/admin/reset-orders', (req, res) => {
  const data = loadData();
  data.orders = [];
  data.tokenCounter = 100;
  saveData(data);
  res.json({ success: true });
});

// Admin: Change Password
app.post('/api/admin/password', (req, res) => {
  const { newPassword } = req.body;
  if (!newPassword || newPassword.length < 4) return res.status(400).json({ error: 'Password kam se kam 4 characters ka rakhein' });
  const data = loadData();
  data.adminPassword = newPassword;
  saveData(data);
  res.json({ success: true });
});

// Admin: Download CSV Report
app.get('/api/admin/report.csv', (req, res) => {
  const data = loadData();
  const rows = [
    ['Token', 'Time', 'Outlet', 'Guest Name', 'Phone', 'Table/Note', 'Items', 'Total (INR)', 'Payment Status', 'Order Status']
  ];
  data.orders.forEach(o => {
    const itemsText = o.items.map(i => `${i.name} x${i.qty}`).join(' | ');
    rows.push([
      o.token, `"${o.createdAt}"`, `"${o.outletName}"`, `"${o.guestName}"`,
      `"${o.guestPhone}"`, `"${o.tableOrNote}"`, `"${itemsText}"`,
      o.total, o.paymentStatus, o.orderStatus
    ]);
  });
  const csv = rows.map(r => r.join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="orders-report.csv"');
  res.send(csv);
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));