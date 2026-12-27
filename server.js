// La Puerta de Don Neón — servidor conector TikTok LIVE -> APK
// Lee el LIVE PÚBLICO por nombre de usuario. No pide ni usa contraseña,
// códigos ni sesión de TikTok. Solo reenvía eventos públicos:
// comentarios, regalos, likes, seguidores y entradas al LIVE.
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const DEFAULT_USER = (process.env.TIKTOK_USERNAME || 'jose.miguel.vnz').replace(/^@/, '');

let TikTokLiveConnection, WebcastEvent;
try {
  ({ TikTokLiveConnection, WebcastEvent } = require('tiktok-live-connector'));
} catch (e) {
  console.error('Falta instalar dependencias: npm install');
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('La Puerta de Don Neón — conector activo. Conecta la APK por WebSocket (wss://).');
});
const wss = new WebSocketServer({ server });

let tiktok = null;
let currentUser = null;
let reconnectTimer = null;

function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(msg);
  }
}
function status(message) { broadcast({ type: 'status', message }); console.log(message); }

function usernameOf(d) {
  return (d && (d.uniqueId || d.username || (d.user && (d.user.uniqueId || d.user.nickname)) || d.nickname)) || 'invitado';
}

function connectTikTok(username) {
  if (!TikTokLiveConnection) { status('Servidor sin la librería de TikTok: ejecuta npm install'); return; }
  if (tiktok && currentUser === username) return;
  if (tiktok) { try { tiktok.disconnect(); } catch (e) {} tiktok = null; }
  currentUser = username;
  status('Buscando el LIVE de @' + username + ' …');
  tiktok = new TikTokLiveConnection(username, { processInitialData: false });

  tiktok.connect()
    .then(state => status('🟢 Conectado al LIVE de @' + username + ' (sala ' + (state && state.roomId) + ')'))
    .catch(err => {
      status('🔴 @' + username + ' aún no está en LIVE o TikTok rechazó la conexión. Reintento en 30 s.');
      console.error(err && err.message);
      scheduleReconnect(username);
    });

  const on = (names, fn) => names.forEach(n => { try { tiktok.on(n, fn); } catch (e) {} });
  const E = WebcastEvent || {};
  on([E.CHAT || 'chat'], d => broadcast({
    type: 'comment', username: usernameOf(d),
    comment: d.comment || d.text || ''
  }));
  on([E.GIFT || 'gift'], d => {
    if (d.repeatEnd === false) return;
    const coins = (d.diamondCount || (d.giftDetails && d.giftDetails.diamondCount) || d.coins || 1)
      * (d.repeatCount || 1);
    broadcast({
      type: 'gift', username: usernameOf(d), coins,
      giftName: d.giftName || (d.giftDetails && d.giftDetails.giftName) || 'regalo'
    });
  });
  on([E.LIKE || 'like'], d => broadcast({
    type: 'like', username: usernameOf(d), count: d.likeCount || d.count || 1
  }));
  on([E.FOLLOW || 'follow'], d => broadcast({ type: 'follow', username: usernameOf(d) }));
  on([E.MEMBER || 'member'], d => broadcast({ type: 'join', username: usernameOf(d) }));
  on([E.STREAM_END || 'streamEnd', 'disconnected'], () => {
    status('El LIVE terminó o se desconectó. Reintento en 30 s.');
    scheduleReconnect(username);
  });
  on(['error'], err => console.error('TikTok error:', err && err.message));
}

function scheduleReconnect(username) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => { tiktok = null; connectTikTok(username); }, 30000);
}

wss.on('connection', ws => {
  ws.send(JSON.stringify({ type: 'status', message: 'APK conectada al servidor. Esperando el LIVE de @' + currentUser }));
  ws.on('message', raw => {
    try {
      const d = JSON.parse(raw.toString());
      if (d.type === 'subscribe' && d.tiktokUsername) {
        connectTikTok(String(d.tiktokUsername).replace(/^@/, ''));
      }
      if (d.type === 'ping') ws.send(JSON.stringify({ type: 'status', message: 'pong' }));
    } catch (e) { /* mensaje no JSON: ignorar */ }
  });
});

server.listen(PORT, () => {
  console.log('Conector escuchando en puerto ' + PORT + ' para @' + DEFAULT_USER);
  connectTikTok(DEFAULT_USER);
});
