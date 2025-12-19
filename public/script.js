document.addEventListener('DOMContentLoaded', () => {
    const getEl = (id) => document.getElementById(id);
    const els = {
        loginScreen: getEl('login-screen'), appScreen: getEl('app-screen'),
        roomInput: getEl('room-input'), nameInput: getEl('name-input'), joinBtn: getEl('join-btn'),
        userList: getEl('user-list'), userCount: getEl('user-count'),
        chatArea: getEl('chat-area'), msgInput: getEl('msg-input'), sendBtn: getEl('send-btn'),
        fileInput: getEl('file-input'), roomDisplay: getEl('room-display'), dragOverlay: getEl('drag-overlay'),
        loginThemeBtn: getEl('login-theme-btn'), appThemeBtn: getEl('app-theme-btn'),
        qrBtn: getEl('qr-btn'), qrModal: getEl('qr-modal'), closeQrBtn: getEl('close-qr-btn'),
        screenShareBtn: getEl('screen-share-btn'), videoModal: getEl('video-modal'), closeVideoBtn: getEl('close-video-btn'), remoteVideo: getEl('remote-video'),
        myAvatarPreview: getEl('my-avatar-preview'), myNamePreview: getEl('my-name-preview'),
        emojiBtn: getEl('emoji-btn'), emojiPicker: getEl('emoji-picker'),
        keepAliveAudio: getEl('keep-alive-audio'), notifyAudio: getEl('notify-sound'),
        // 🌟 新增图片预览元素
        imgModal: getEl('image-viewer-modal'), fullImg: getEl('full-image-preview'), closeImgBtn: getEl('close-img-viewer')
    };

    if (typeof io === 'undefined') {
        alert('Socket.io Error: 无法连接服务器');
        return;
    }
    const socket = io();

    let roomId;
    let myIdentity = {};
    const peers = {}; 
    let localStream = null;
    let senders = [];
    const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

    // 🌟 全局挂载图片预览函数 (供 onclick 调用)
    window.viewImage = (url) => {
        if(els.imgModal && els.fullImg) {
            els.fullImg.src = url;
            els.imgModal.classList.remove('hidden');
        }
    };
    
    // 关闭图片预览
    if(els.closeImgBtn) {
        els.closeImgBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            els.imgModal.classList.add('hidden');
            els.fullImg.src = '';
        });
    }
    // 点击背景也能关闭
    if(els.imgModal) {
        els.imgModal.addEventListener('click', () => {
            els.imgModal.classList.add('hidden');
            els.fullImg.src = '';
        });
    }

    function linkify(text) {
        const urlRegex = /(https?:\/\/[^\s]+)|(www\.[^\s]+)/g;
        return text.replace(urlRegex, (url) => {
            let href = url;
            if (!href.startsWith('http')) href = 'http://' + href;
            return `<a href="${href}" target="_blank">${url}</a>`;
        });
    }

    const activateKeepAlive = () => { if(els.keepAliveAudio?.paused) els.keepAliveAudio.play().catch(()=>{}); };
    const playNotification = () => { if(els.notifyAudio) els.notifyAudio.play().catch(()=>{}); };

    function updateThemeUI(isDark) {
        if (isDark) { document.body.classList.add('dark-mode'); els.loginThemeBtn.textContent='☀️'; els.appThemeBtn.textContent='☀️'; }
        else { document.body.classList.remove('dark-mode'); els.loginThemeBtn.textContent='🌙'; els.appThemeBtn.textContent='🌙'; }
    }
    const toggleTheme = () => {
        const isDark = !document.body.classList.contains('dark-mode');
        updateThemeUI(isDark); localStorage.setItem('theme', isDark?'dark':'light');
    };
    if (localStorage.getItem('theme') === 'dark') updateThemeUI(true);
    els.loginThemeBtn.addEventListener('click', toggleTheme);
    els.appThemeBtn.addEventListener('click', toggleTheme);

    function generateIdentity(customName = null) {
        let name = customName;
        if (!name) {
            const stored = localStorage.getItem('savedName');
            name = stored ? stored : 'User_' + Math.floor(Math.random() * 9999);
            if(stored && els.nameInput) els.nameInput.value = stored;
        }
        myIdentity.name = name;
        myIdentity.avatar = `https://api.dicebear.com/7.x/adventurer/svg?seed=${name}&backgroundColor=b6e3f4`;
        els.myAvatarPreview.src = myIdentity.avatar;
        els.myNamePreview.textContent = myIdentity.name;
    }
    generateIdentity();

    if(els.nameInput) {
        els.nameInput.addEventListener('input', (e) => {
            const val = e.target.value.trim();
            if(val) generateIdentity(val);
        });
    }

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('room')) els.roomInput.value = urlParams.get('room');

    els.joinBtn.addEventListener('click', () => {
        roomId = els.roomInput.value.trim();
        if (!roomId) return alert('请输入房间号');
        if (!socket.connected) return alert('未连接到服务器');

        const inputName = els.nameInput.value.trim();
        if(inputName) {
            generateIdentity(inputName);
            localStorage.setItem('savedName', inputName);
        }

        try { activateKeepAlive(); } catch(e){}
        try { if(Notification.permission === 'default') Notification.requestPermission(); } catch(e){}

        socket.emit('join-room', { roomId, identity: myIdentity });
        
        els.loginScreen.classList.add('hidden');
        els.loginThemeBtn.classList.add('hidden');
        els.appScreen.classList.remove('hidden');
        els.roomDisplay.textContent = `ID: ${roomId}`;
        
        els.roomInput.blur();
        els.nameInput.blur();
        updateUserList();
    });

    socket.on('all-users', (users) => { users.forEach(user => createPeer(user.id, socket.id, user.identity)); updateUserList(); });
    
    socket.on('user-joined', (payload) => { 
        addSystemMsg(`👋 ${payload.identity.name} 加入节点`);
        if(!els.qrModal.classList.contains('hidden')) {
            els.qrModal.classList.add('hidden');
        }
    });

    socket.on('signal', async (data) => {
        const { callerID, signal, identity } = data;
        if (!peers[callerID]) addPeer(callerID, socket.id, identity);
        const item = peers[callerID];
        try {
            if (signal.type === 'offer') {
                if (item.peer.signalingState !== "stable") await Promise.all([item.peer.setLocalDescription({type: "rollback"}), item.peer.setRemoteDescription(signal)]);
                else await item.peer.setRemoteDescription(signal);
                const answer = await item.peer.createAnswer();
                await item.peer.setLocalDescription(answer);
                socket.emit('signal', { target: callerID, callerID: socket.id, signal: answer });
            } else if (signal.type === 'answer') { await item.peer.setRemoteDescription(signal);
            } else if (signal.candidate) { await item.peer.addIceCandidate(signal.candidate); }
        } catch(e) {}
    });
    socket.on('user-left', (id) => { if(peers[id]) { addSystemMsg(`🏃 ${peers[id].identity.name} 断开`); peers[id].peer.close(); delete peers[id]; updateUserList(); } });

    function createPeer(targetId, myId, identity) {
        const peer = new RTCPeerConnection(rtcConfig);
        const dc = peer.createDataChannel("chat");
        setupDataChannel(dc, targetId);
        peers[targetId] = { peer, identity, dataChannel: dc };
        setupPeerEvents(peer, targetId, myId);
        peer.createOffer().then(o => peer.setLocalDescription(o)).then(() => socket.emit('signal', { target: targetId, callerID: myId, signal: peer.localDescription }));
    }
    function addPeer(incomingId, myId, identity) {
        const peer = new RTCPeerConnection(rtcConfig);
        peer.ondatachannel = (e) => { const dc = e.channel; setupDataChannel(dc, incomingId); if(peers[incomingId]) peers[incomingId].dataChannel = dc; };
        peers[incomingId] = { peer, identity };
        setupPeerEvents(peer, incomingId, myId);
    }
    function setupPeerEvents(peer, targetId, myId) {
        peer.onicecandidate = (e) => { if (e.candidate) socket.emit('signal', { target: targetId, callerID: myId, signal: { candidate: e.candidate } }); };
        peer.ontrack = (e) => { els.remoteVideo.srcObject = e.streams[0]; els.videoModal.classList.remove('hidden'); };
    }

    let receivedChunks = {}; let receivingMeta = {};
    function setupDataChannel(dc, peerId) { dc.onopen=()=>updateUserList(); dc.onclose=()=>updateUserList(); dc.onmessage=(e)=>handleDataMessage(e, peerId); }
    
    function handleDataMessage(e, peerId) {
        const data = e.data;
        const sender = peers[peerId]?.identity;
        const sName = sender ? sender.name : 'Unknown';
        if (typeof data === 'string') {
            try {
                const msg = JSON.parse(data);
                playNotification();
                if (msg.type === 'text') {
                    addMessage(msg.content, 'theirs', sName, sender.avatar);
                    notify(sName, msg.content);
                } else if (msg.type === 'file-meta') {
                    receivingMeta[peerId] = msg; receivedChunks[peerId] = [];
                    createFileBubble('theirs', msg.name, msg.size, msg.fileId, sName, sender.avatar);
                    notify(sName, `发送文件: ${msg.name}`);
                }
            } catch (e) {}
        } else {
            if (!receivingMeta[peerId]) return;
            if (!receivedChunks[peerId]) receivedChunks[peerId] = [];
            receivedChunks[peerId].push(data);
            const curSize = receivedChunks[peerId].reduce((acc, c) => acc + c.byteLength, 0);
            updateProgress(receivingMeta[peerId].fileId, curSize, receivingMeta[peerId].size);
            if (curSize >= receivingMeta[peerId].size) {
                const blob = new Blob(receivedChunks[peerId]);
                const url = URL.createObjectURL(blob);
                playNotification();
                completeDownload(receivingMeta[peerId].fileId, receivingMeta[peerId].name, url);
                receivedChunks[peerId] = []; receivingMeta[peerId] = null;
            }
        }
    }
    
    function broadcastData(data) { const json=JSON.stringify(data); Object.values(peers).forEach(p=>{if(p.dataChannel?.readyState==='open')p.dataChannel.send(json)}); }
    function broadcastChunk(chunk) { Object.values(peers).forEach(p=>{if(p.dataChannel?.readyState==='open')p.dataChannel.send(chunk)}); }
    
    function notify(title, body) {
        if(document.hidden && Notification.permission==='granted') new Notification(title, { body, icon: '/favicon.ico' });
    }

    els.sendBtn.addEventListener('click', sendText);
    els.msgInput.addEventListener('keypress', (e) => e.key === 'Enter' && sendText());
    function sendText() {
        const text = els.msgInput.value.trim();
        if(!text) return;
        broadcastData({ type: 'text', content: text });
        addMessage(text, 'mine', myIdentity.name, myIdentity.avatar);
        els.msgInput.value = '';
    }

    document.addEventListener('paste', (e) => {
        const items = (e.clipboardData || e.originalEvent.clipboardData).items;
        for (let item of items) {
            if (item.kind === 'file') {
                e.preventDefault();
                const file = item.getAsFile();
                if(file) {
                    handleFiles([file]);
                    const msg = addSystemMsg('📸 截图已添加到发送队列');
                    setTimeout(() => msg.remove(), 2000);
                }
                return;
            }
        }
    });

    const fileQueue = []; let isSending = false;
    els.fileInput.addEventListener('change', () => { handleFiles(els.fileInput.files); els.fileInput.value = ''; });
    if(els.dragOverlay) {
        document.addEventListener('dragover', (e) => { e.preventDefault(); els.dragOverlay.classList.remove('hidden'); });
        els.dragOverlay.addEventListener('dragleave', (e) => { e.preventDefault(); els.dragOverlay.classList.add('hidden'); });
        els.dragOverlay.addEventListener('drop', (e) => { e.preventDefault(); els.dragOverlay.classList.add('hidden'); handleFiles(e.dataTransfer.files); });
    }
    function handleFiles(files) {
        activateKeepAlive();
        if (Object.keys(peers).length === 0) return alert('房间里还没其他人');
        for (let i = 0; i < files.length; i++) fileQueue.push(files[i]);
        processQueue();
    }
    async function processQueue() {
        if (isSending || fileQueue.length === 0) return;
        isSending = true; await sendFileReal(fileQueue.shift()); isSending = false; processQueue();
    }
    async function sendFileReal(file) {
        return new Promise(async (resolve) => {
            const fileId = Date.now() + '_' + Math.random().toString(36).substr(2, 5);
            broadcastData({ type: 'file-meta', name: file.name, size: file.size, fileId: fileId });
            createFileBubble('mine', file.name, file.size, fileId, myIdentity.name, myIdentity.avatar);
            
            const chunkSize = 64 * 1024; 
            let offset = 0;
            const readAndSend = async () => {
                if(offset >= file.size) { completeUpload(fileId); resolve(); return; }
                const anyPeer = Object.values(peers).find(p => p.dataChannel?.readyState === 'open');
                if (anyPeer && anyPeer.dataChannel.bufferedAmount > 16 * 1024 * 1024) { setTimeout(readAndSend, 50); return; }
                const chunkBlob = file.slice(offset, offset + chunkSize);
                const arrayBuffer = await chunkBlob.arrayBuffer();
                broadcastChunk(arrayBuffer);
                offset += arrayBuffer.byteLength;
                updateProgress(fileId, offset, file.size);
                requestAnimationFrame(readAndSend);
            };
            readAndSend();
        });
    }

    if (els.screenShareBtn) els.screenShareBtn.addEventListener('click', async () => {
        if (Object.keys(peers).length === 0) return alert('没人在线');
        if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return alert('需 HTTPS');
        try {
            activateKeepAlive();
            localStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
            localStream.getTracks().forEach(track => {
                Object.values(peers).forEach(p => { const s = p.peer.addTrack(track, localStream); senders.push({peer:p.peer, sender:s}); });
                track.onended = stopScreenShare;
            });
            Object.values(peers).forEach(p => { p.peer.createOffer().then(o => p.peer.setLocalDescription(o)).then(() => socket.emit('signal', { target: Object.keys(peers).find(k=>peers[k]===p), callerID: socket.id, signal: p.peer.localDescription })); });
            addSystemMsg('💻 共享屏幕中...');
            els.screenShareBtn.disabled = true; els.screenShareBtn.style.opacity = "0.5";
        } catch (e) {}
    });
    function stopScreenShare() {
        if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
        senders.forEach(s => { try{s.peer.removeTrack(s.sender)}catch(e){} }); senders = [];
        els.screenShareBtn.disabled = false; els.screenShareBtn.style.opacity = "1";
    }
    els.closeVideoBtn.addEventListener('click', () => { els.videoModal.classList.add('hidden'); els.remoteVideo.srcObject = null; });

    function updateUserList() {
        els.userList.innerHTML = '';
        els.userList.insertAdjacentHTML('beforeend', `<div class="user-item"><img src="${myIdentity.avatar}"><span>${myIdentity.name}</span><span class="self-tag">ME</span></div>`);
        let count = 1;
        Object.keys(peers).forEach(id => {
            const p = peers[id];
            const html = `<div class="user-item"><img src="${p.identity.avatar}"><span>${p.identity.name}</span>${(p.dataChannel?.readyState==='open')?'<div class="online-dot"></div>':'<span style="font-size:0.7rem;color:#999">...</span>'}</div>`;
            els.userList.insertAdjacentHTML('beforeend', html); count++;
        });
        els.userCount.textContent = count;
        document.getElementById('status-bar').textContent = `已连接 ${Object.values(peers).filter(p=>p.dataChannel?.readyState==='open').length} 节点`;
    }
    
    function addMessage(text, type, name, avatar) {
        const html = `<div class="msg-wrapper ${type}"><img class="avatar" src="${avatar}"><div class="msg-content-col"><span class="sender-name-tag">${name}</span><div class="msg-bubble">${linkify(text)}</div></div></div>`;
        els.chatArea.insertAdjacentHTML('beforeend', html); els.chatArea.scrollTop = els.chatArea.scrollHeight;
    }
    
    function createFileBubble(type, name, size, fileId, senderName, avatar) {
        const html = `
            <div class="msg-wrapper ${type}">
                <img class="avatar" src="${avatar}">
                <div class="msg-content-col">
                    <span class="sender-name-tag">${senderName}</span>
                    <div class="msg-bubble file-bubble">
                        <div class="file-card">
                            <div class="progress-header">
                                <div class="file-name">${name}</div>
                                <div class="progress-percent" id="text-${fileId}">0%</div>
                            </div>
                            <div class="file-size">${formatSize(size)}</div>
                            <div class="progress-container"><div class="progress-bar" id="prog-${fileId}"></div></div>
                            <div id="action-${fileId}">${type==='mine'?'等待...':'接收...'}</div>
                        </div>
                    </div>
                </div>
            </div>`;
        els.chatArea.insertAdjacentHTML('beforeend', html); els.chatArea.scrollTop = els.chatArea.scrollHeight;
    }
    
    function addSystemMsg(text) { 
        const div = document.createElement('div');
        div.className = 'system-msg';
        div.innerText = text;
        els.chatArea.appendChild(div); 
        els.chatArea.scrollTop = els.chatArea.scrollHeight; 
        return div;
    }
    
    function updateProgress(id, current, total) { 
        const bar = getEl(`prog-${id}`); 
        const text = getEl(`text-${id}`);
        const percent = Math.floor((current / total) * 100);
        if(bar) bar.style.width = `${percent}%`;
        if(text) text.innerText = `${percent}%`;
    }
    
    function completeUpload(id){ 
        const el=getEl(`action-${id}`); 
        const text = getEl(`text-${id}`);
        if(el) el.innerHTML=`<div class="success-badge"><span class="success-icon">✓</span>SENT</div>`; 
        if(text) text.innerText = '100%';
    }
    
    // 🌟 修复：图片点击预览逻辑
    function completeDownload(id, name, url) { 
        const el = getEl(`action-${id}`); 
        const text = getEl(`text-${id}`);
        if(text) text.innerText = '100%';
        if(!el) return;
        
        const ext = name.split('.').pop().toLowerCase();
        const isImg = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext);
        const isVideo = ['mp4', 'webm', 'ogg'].includes(ext);

        let previewHtml = '';
        // 使用 window.viewImage (我们在上面定义的全局函数)
        if(isImg) previewHtml = `<img class="preview-media" src="${url}" onclick="window.viewImage('${url}')">`;
        else if(isVideo) previewHtml = `<video class="preview-media" src="${url}" controls></video>`;

        el.innerHTML = `
            ${previewHtml}
            <a href="${url}" download="${name}" class="download-btn">⬇ 保存</a>
        `; 
    }

    function formatSize(b){ if(b===0)return'0 B'; const i=Math.floor(Math.log(b)/Math.log(1024)); return(b/Math.pow(1024,i)).toFixed(2)+' '+['B','KB','MB'][i]; }

    els.qrBtn.addEventListener('click', () => { els.qrModal.classList.remove('hidden'); document.getElementById("qrcode").innerHTML=''; new QRCode(document.getElementById("qrcode"), { text: `${location.protocol}//${location.hostname}:${location.port}/?room=${roomId}`, width: 200, height: 200 }); });
    els.closeQrBtn.addEventListener('click', () => els.qrModal.classList.add('hidden'));
    els.emojiBtn.addEventListener('click', (e) => { e.stopPropagation(); els.emojiPicker.classList.toggle('hidden'); });
    document.addEventListener('click', (e) => { if(!els.emojiPicker.contains(e.target) && e.target !== els.emojiBtn) els.emojiPicker.classList.add('hidden'); });
    els.emojiPicker.querySelectorAll('span').forEach(s => s.addEventListener('click', () => els.msgInput.value += s.innerText));

    const initParticles = () => {
        const c = document.getElementById('tech-canvas'), ctx = c.getContext('2d');
        let w, h, particles = [];
        const resize = () => { w = c.width = window.innerWidth; h = c.height = window.innerHeight; };
        const mouse = { x: null, y: null };
        window.addEventListener('resize', () => { resize(); init(); });
        window.addEventListener('mousemove', (e) => { mouse.x = e.x; mouse.y = e.y; });
        window.addEventListener('mouseleave', () => { mouse.x = null; mouse.y = null; });
        class P {
            constructor() { this.x=Math.random()*w; this.y=Math.random()*h; this.vx=(Math.random()-.5)*1.5; this.vy=(Math.random()-.5)*1.5; this.s=Math.random()*2+1; this.a=Math.random()*.5+.3; }
            u() { this.x+=this.vx; this.y+=this.vy; if(this.x<0||this.x>w)this.vx*=-1; if(this.y<0||this.y>h)this.vy*=-1; if(mouse.x){ const dx=mouse.x-this.x, dy=mouse.y-this.y, d=Math.sqrt(dx*dx+dy*dy); if(d<150){ this.x-=(dx/d)*((150-d)/150)*3; this.y-=(dy/d)*((150-d)/150)*3; } } }
            d(dark) { ctx.beginPath(); ctx.arc(this.x,this.y,this.s,0,7); ctx.fillStyle=dark?`rgba(102,252,241,${this.a})`:`rgba(74,144,226,${this.a})`; if(dark){ctx.shadowBlur=10;ctx.shadowColor="rgba(102,252,241,0.5)";} else {ctx.shadowBlur=0;} ctx.fill(); }
        }
        const init = () => { particles = []; for(let i=0;i<(window.innerWidth<600?50:120);i++) particles.push(new P()); };
        const anim = () => {
            ctx.clearRect(0,0,w,h); const dark = document.body.classList.contains('dark-mode');
            particles.forEach((p, i) => {
                p.u(); p.d(dark);
                for(let j=i+1; j<particles.length; j++) {
                    const dx=p.x-particles[j].x, dy=p.y-particles[j].y, d=Math.sqrt(dx*dx+dy*dy);
                    if(d<100) { ctx.beginPath(); ctx.strokeStyle=dark?`rgba(102,252,241,${1-d/100})`:`rgba(74,144,226,${1-d/100})`; ctx.moveTo(p.x,p.y); ctx.lineTo(particles[j].x,particles[j].y); ctx.stroke(); }
                }
            }); requestAnimationFrame(anim);
        };
        resize(); init(); anim();
    };
    initParticles();
});