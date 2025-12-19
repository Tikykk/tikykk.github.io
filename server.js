const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    maxHttpBufferSize: 1e8,
    cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname, 'public')));

const users = {}; 
const rooms = {}; 

io.on('connection', (socket) => {
    socket.on('join-room', (data) => {
        const { roomId, identity } = data;
        users[socket.id] = { roomId, identity };
        if (!rooms[roomId]) rooms[roomId] = new Set();
        
        const usersInRoom = Array.from(rooms[roomId]).filter(id => id !== socket.id);
        const peersToConnect = usersInRoom.map(id => ({
            id: id,
            identity: users[id].identity
        }));
        
        socket.emit('all-users', peersToConnect);
        socket.join(roomId);
        rooms[roomId].add(socket.id);
        socket.to(roomId).emit('user-joined', { id: socket.id, identity: identity });
    });

    socket.on('signal', (payload) => {
        if (users[payload.target]) {
            io.to(payload.target).emit('signal', {
                signal: payload.signal,
                callerID: payload.callerID,
                identity: users[payload.callerID]?.identity
            });
        }
    });

    socket.on('disconnect', () => {
        const user = users[socket.id];
        if (user) {
            const { roomId } = user;
            if (rooms[roomId]) {
                rooms[roomId].delete(socket.id);
                socket.to(roomId).emit('user-left', socket.id);
                if (rooms[roomId].size === 0) delete rooms[roomId];
            }
            delete users[socket.id];
        }
    });
});

function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) return iface.address;
        }
    }
    return 'localhost';
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🚀 DropLink Pro 已启动！`);
    console.log(`👉 电脑访问: http://localhost:${PORT}`);
    console.log(`👉 手机访问: http://${getLocalIP()}:${PORT}\n`);
});