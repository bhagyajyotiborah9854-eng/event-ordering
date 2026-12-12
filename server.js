const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const defaultData = {
  admin: { username: 'admin', password: '123' },
  outlets: [
    { id: 'out-1', name: 'Chai & Snacks', username: 'chai', password: '123' }
  ],
  menu: [
    { id: 'm-1', outletId: 'out-1', name: 'Masala Chai', price: 20, image: '' },
    { id: 'm-2', outletId: 'out-1', name: 'Samosa', price: 30, image: '' }
  ],
  orders: [],
  nextToken: 101
};

function readData() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(defaultData, null, 2));
    return JSON.parse(JSON.stringify(defaultData));
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      admin: parsed.admin || { ...defaultData.admin },
      outlets: Array.isArray(parsed.outlets) ? parsed.outlets : [],
      menu: Array.isArray(parsed.menu) ? parsed.menu : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      nextToken: typeof parsed.nextToken === 'number' ? parsed.nextToken : 101
    };
  } catch (err) {
    return JSON.parse(JSON.stringify(defaultData));
  }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

app.get('/api/storefront', (req, res) => {
  const db = readData();
  const safeOutlets = db.outlets.map(o => ({ id: o.id, name: o.name }));
  res.json({ outlets: safeOutlets, menu: db.menu });
});

app.post('/api/login', (req, res) => {
  const { role, username, password } = req.body || {};
  const db = readData();

  if (role === 'admin') {
    if (username === db.admin.username && password === db.admin.password) {
      return res.json({ success: true });
    }
    return res.json({ success: false, error: 'Invalid admin credentials' });
  }

  if (role === 'outlet') {
    const found = db.outlets.find(o => o.username === username && o.password === password);
    if (found) {
      return res.json({ success: true, outlet: { id: found.id, name: found.name } });
    }
    return res.json({ success: false, error: 'Invalid outlet credentials' });
  }

  res.json({ success: false, error: 'Invalid login role' });
});

app.get('/api/admin/state', (req, res) => {
  const db = readData();
  res.json({ outlets: db.outlets, menu: db.menu });
});

app.post('/api/admin/outlets', (req, res) => {
  const { name, username, password } = req.body || {};
  if (!name || !username || !password) {
    return res.json({ success: false, error: 'All fields required' });
  }
  const db = readData();
  if (db.outlets.some(o => o.username === username)) {
    return res.json({ success: false, error: 'Username already exists' });
  }
  const newOutlet = {
    id: 'out-' + Date.now(),
    name: String(name).trim(),
    username: String(username).trim(),
    password: String(password).trim()
  };
  db.outlets.push(newOutlet);
  writeData(db);
  res.json({ success: true, outlet: newOutlet });
});

app.delete('/api/admin/outlets/:id', (req, res) => {
  const db = readData();
  db.outlets = db.outlets.filter(o => o.id !== req.params.id);
  db.menu = db.menu.filter(m => m.outletId !== req.params.id);
  writeData(db);
  res.json({ success: true });
});

app.post('/api/admin/menu', (req, res) => {
  const { outletId, name, price, image } = req.body || {};
  const numericPrice = Number(price);
  if (!outletId || !name || isNaN(numericPrice) || numericPrice < 0) {
    return res.json({ success: false, error: 'Valid outlet, name, and price required' });
  }
  const db = readData();
  const outlet = db.outlets.find(o => o.id === outletId);
  if (!outlet) {
    return res.json({ success: false, error: 'Outlet not found' });
  }
  const cleanImage = typeof image === 'string' ? image.trim() : '';
  const newItem = {
    id: 'm-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    outletId,
    name: String(name).trim(),
    price: numericPrice,
    image: cleanImage
  };
  db.menu.push(newItem);
  writeData(db);
  res.json({ success: true, item: newItem });
});

app.delete('/api/admin/menu/:id', (req, res) => {
  const db = readData();
  db.menu = db.menu.filter(m => m.id !== req.params.id);
  writeData(db);
  res.json({ success: true });
});

app.post('/api/orders', (req, res) => {
  const { guestName, guestPhone, tableOrNote, items } = req.body || {};
  if (!guestName || !Array.isArray(items) || !items.length) {
    return res.json({ success: false, error: 'Guest name and cart items required' });
  }

  const db = readData();
  const groupedByOutlet = {};

  for (const item of items) {
    const menuItem = db.menu.find(m => m.id === item.id);
    if (!menuItem) continue;
    const qty = Math.max(1, parseInt(item.qty, 10) || 1);
    const outlet = db.outlets.find(o => o.id === menuItem.outletId);
    if (!outlet) continue;

    if (!groupedByOutlet[outlet.id]) {
      groupedByOutlet[outlet.id] = {
        outletId: outlet.id,
        outletName: outlet.name,
        items: [],
        total: 0
      };
    }
    groupedByOutlet[outlet.id].items.push({
      id: menuItem.id,
      name: menuItem.name,
      price: menuItem.price,
      qty
    });
    groupedByOutlet[outlet.id].total += menuItem.price * qty;
  }

  const groups = Object.values(groupedByOutlet);
  if (!groups.length) {
    return res.json({ success: false, error: 'No valid menu items in cart' });
  }

  const createdOrders = [];
  const nowStr = new Date().toLocaleString('en-IN');

  for (const g of groups) {
    const order = {
      id: 'ord-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      token: '#' + db.nextToken,
      outletId: g.outletId,
      outletName: g.outletName,
      guestName: String(guestName).trim(),
      guestPhone: String(guestPhone || '').trim(),
      tableOrNote: String(tableOrNote || '').trim(),
      items: g.items,
      total: g.total,
      paymentStatus: 'Pending',
      orderStatus: 'New',
      createdAt: nowStr
    };
    db.nextToken += 1;
    db.orders.unshift(order);
    createdOrders.push(order);
  }

  writeData(db);
  res.json({ success: true, orders: createdOrders });
});

app.get('/api/orders', (req, res) => {
  const db = readData();
  const { outletId } = req.query;
  if (outletId) {
    return res.json(db.orders.filter(o => o.outletId === outletId));
  }
  res.json(db.orders);
});

app.patch('/api/orders/:id', (req, res) => {
  const { orderStatus, paymentStatus } = req.body || {};
  const db = readData();
  const order = db.orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ success: false, error: 'Order not found' });

  if (orderStatus) order.orderStatus = orderStatus;
  if (paymentStatus) order.paymentStatus = paymentStatus;

  writeData(db);
  res.json({ success: true, order });
});

app.post('/api/admin/reset-orders', (req, res) => {
  const db = readData();
  db.orders = [];
  db.nextToken = 101;
  writeData(db);
  res.json({ success: true });
});

app.post('/api/admin/password', (req, res) => {
  const { newPassword } = req.body || {};
  if (!newPassword) return res.json({ success: false, error: 'Password required' });
  const db = readData();
  db.admin.password = String(newPassword).trim();
  writeData(db);
  res.json({ success: true });
});

app.get('/api/admin/report.csv', (req, res) => {
  const db = readData();
  const headers = ['Token', 'Outlet', 'Guest Name', 'Phone', 'Note', 'Items', 'Total', 'Payment Status', 'Order Status', 'Created At'];
  const rows = db.orders.map(o => [
    o.token,
    o.outletName,
    o.guestName,
    o.guestPhone,
    o.tableOrNote,
    o.items.map(i => `${i.name} x${i.qty}`).join('; '),
    o.total,
    o.paymentStatus,
    o.orderStatus,
    o.createdAt
  ]);

  const csvContent = [headers, ...rows]
    .map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="orders-report.csv"');
  res.send(csvContent);
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

