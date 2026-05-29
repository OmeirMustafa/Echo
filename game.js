const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
let width, height;

// State
let level = 1;
let score = 0;
let streak = 0;
let mistakes = 0;
let nodes = [];
let gameState = 'splash'; // splash, demo, waiting, playing, gameover, celebrating, share
let puzzlesCompleted = 0;
let puzzleCountInLevel = 0;
let highScore = parseInt(localStorage.getItem('echo_highscore') || '0', 10);
let deviations = JSON.parse(localStorage.getItem('echo_deviations') || '[]');
let currentHighBeaten = false;

// Config
const NODE_RADIUS = 24;
const PADDING = 60;
const MIN_DIST = 80;

// Audio
let audioCtx;

// Input
let isDrawing = false;
let currentPath = [];
let expectedNodeIndex = 0;
let lastHitTime = 0;
let demoStartTime = 0;
let demoIntervals = []; 
let waitStartTime = 0;

// Visuals / Juice
let effects = []; 
let edgeGlowStartTime = 0;
let personalBestSweepTime = 0;
let pbSweepColor = '#EF9F27';

function init() {
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);

    // Input events
    canvas.addEventListener('touchstart', handleStart, {passive: false});
    canvas.addEventListener('touchmove', handleMove, {passive: false});
    canvas.addEventListener('touchend', handleEnd);
    canvas.addEventListener('mousedown', handleStart);
    canvas.addEventListener('mousemove', handleMove);
    canvas.addEventListener('mouseup', handleEnd);

    document.getElementById('splash-screen').addEventListener('click', startAudioAndGame);
    document.getElementById('retry-btn').addEventListener('click', retryPuzzle);
    document.getElementById('share-btn').addEventListener('click', shareResonance);
    document.getElementById('continue-btn').addEventListener('click', nextPuzzleAfterShare);

    requestAnimationFrame(loop);
}

function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);
}

function startAudioAndGame() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    document.getElementById('splash-screen').classList.add('hidden');
    startPuzzle();
}

function playTone(index) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    
    osc.type = 'sine';
    osc.frequency.value = 220 + (index * 55);
    
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    
    const now = audioCtx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.5, now + 0.005); 
    gain.gain.setValueAtTime(0.5, now + 0.155); 
    gain.gain.linearRampToValueAtTime(0, now + 0.180); 
    
    osc.start(now);
    osc.stop(now + 0.180);
}

function vibrate(ms) {
    if (navigator.vibrate) {
        try { navigator.vibrate(ms); } catch (e) {}
    }
}

function generateNodes() {
    const nodeCount = Math.min(4 + Math.floor((level - 1) / 5), 8); 
    nodes = [];
    let attempts = 0;
    while(nodes.length < nodeCount && attempts < 1000) {
        attempts++;
        const x = PADDING + Math.random() * (width - PADDING * 2);
        const y = PADDING + Math.random() * (height - PADDING * 2);
        
        let valid = true;
        for (const n of nodes) {
            const dx = n.x - x;
            const dy = n.y - y;
            if (Math.sqrt(dx*dx + dy*dy) < MIN_DIST) {
                valid = false;
                break;
            }
        }
        if (valid) {
            nodes.push({x, y, index: nodes.length, hit: false, glowAmount: 0});
        }
    }
}

let demoSequenceTimeout;

function startPuzzle() {
    gameState = 'demo';
    mistakes = 0;
    expectedNodeIndex = 0;
    currentPath = [];
    effects = [];
    generateNodes();
    updateHUD();
    
    playDemoSequence();
}

function retryPuzzle() {
    document.getElementById('game-over').classList.add('hidden');
    gameState = 'demo';
    mistakes = 0;
    expectedNodeIndex = 0;
    currentPath = [];
    nodes.forEach(n => { n.hit = false; n.glowAmount = 0; });
    playDemoSequence();
}

function playDemoSequence() {
    let gap = 600 - Math.floor((level - 1) / 5) * 40;
    gap = Math.max(200, gap);
    
    let delay = 500;
    demoIntervals = [];
    
    nodes.forEach((n, i) => {
        n.demoTime = delay;
        setTimeout(() => {
            if(gameState !== 'demo') return;
            playTone(i);
            n.glowAmount = 1;
        }, delay);
        
        if (i < nodes.length - 1) {
            demoIntervals.push(gap);
            delay += gap + 180; 
        } else {
            delay += 180;
        }
    });
    
    setTimeout(() => {
        if(gameState !== 'demo') return;
        gameState = 'waiting';
        waitStartTime = performance.now();
        demoSequenceTimeout = setTimeout(() => {
            if (gameState === 'waiting') {
                gameState = 'demo';
                playDemoSequence(); 
            }
        }, 3000);
    }, delay + 500);
}

function handleStart(e) {
    if (gameState === 'waiting') {
        clearTimeout(demoSequenceTimeout);
        gameState = 'playing';
        expectedNodeIndex = 0;
        lastHitTime = 0;
        demoStartTime = performance.now();
    }
    if (gameState !== 'playing') return;
    
    e.preventDefault();
    isDrawing = true;
    currentPath = [];
    addPoint(e);
}

function handleMove(e) {
    if (!isDrawing || gameState !== 'playing') return;
    e.preventDefault();
    addPoint(e);
}

function handleEnd(e) {
    if (!isDrawing) return;
    e.preventDefault();
    isDrawing = false;
    currentPath = [];
}

function addPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    
    currentPath.push({x, y});
    
    if (expectedNodeIndex < nodes.length) {
        const nextNode = nodes[expectedNodeIndex];
        const dx = x - nextNode.x;
        const dy = y - nextNode.y;
        const dist = Math.sqrt(dx*dx + dy*dy);
        
        if (dist <= 40) {
            hitNode(nextNode);
        }
    }
}

let lastPuzzlesData = [];

function hitNode(node) {
    node.hit = true;
    node.glowAmount = 1;
    playTone(node.index);
    vibrate(30);
    
    const now = performance.now();
    let hitQuality = 'perfect'; 
    let hexColor = '#FFFFFF';
    
    if (expectedNodeIndex > 0) {
        const actualInterval = now - lastHitTime;
        const expectedInterval = demoIntervals[expectedNodeIndex - 1] + 180; 
        const dev = actualInterval - expectedInterval;
        const absDev = Math.abs(dev);
        
        deviations.push(absDev);
        if (deviations.length > 10) deviations.shift();
        try { localStorage.setItem('echo_deviations', JSON.stringify(deviations)); } catch(e){}
        
        let avgDev = deviations.reduce((a,b)=>a+b, 0) / Math.max(1, deviations.length);
        let levelMinTolerance = 150 - Math.floor(level / 3) * 5;
        levelMinTolerance = Math.max(60, levelMinTolerance);
        const tolerance = Math.max(avgDev * 1.2, levelMinTolerance);
        
        let multiplier = 1;
        if (streak >= 10) multiplier = 3;
        else if (streak >= 6) multiplier = 2;
        else if (streak >= 3) multiplier = 1.5;
        
        if (absDev <= 30) {
            hitQuality = 'perfect';
            score += Math.floor(20 * multiplier);
            hexColor = '#EF9F27';
            edgeGlowStartTime = now;
        } else if (absDev <= 80) {
            hitQuality = 'good';
            score += Math.floor(10 * multiplier);
            hexColor = '#1D9E75';
        } else if (absDev <= tolerance) {
            hitQuality = 'okay';
            hexColor = '#FFFFFF';
        } else {
            hitQuality = 'miss';
            hexColor = '#FF3333';
            node.flashColor = hexColor;
            mistakeMade();
            return;
        }
        
        node.flashColor = hexColor;
        
        if (!lastPuzzlesData[puzzleCountInLevel]) lastPuzzlesData[puzzleCountInLevel] = [];
        lastPuzzlesData[puzzleCountInLevel].push({quality: hitQuality});
    } else {
        node.flashColor = '#FFFFFF';
        if (!lastPuzzlesData[puzzleCountInLevel]) lastPuzzlesData[puzzleCountInLevel] = [];
    }
    
    score += 10; 
    updateHUD();
    
    effects.push({
        type: 'ripple',
        x: node.x,
        y: node.y,
        startTime: now,
        duration: 200,
        color: node.flashColor
    });
    
    lastHitTime = now;
    expectedNodeIndex++;
    
    if (expectedNodeIndex === nodes.length) {
        pbSweepColor = hexColor !== '#FFFFFF' ? hexColor : '#EF9F27';
        puzzleComplete();
    }
}

function mistakeMade() {
    mistakes++;
    vibrate([50, 50, 50]);
    isDrawing = false;
    currentPath = [];
    
    if (mistakes >= 3) {
        gameState = 'gameover';
        streak = 0;
        updateHUD();
        document.getElementById('end-message').innerText = 
            (expectedNodeIndex / nodes.length >= 0.7) ? "Almost!" : "Try again";
        document.getElementById('game-over').classList.remove('hidden');
        
        nodes.forEach(n => { n.hit = false; n.glowAmount = 0; });
        let delay = 500;
        nodes.forEach((n, i) => {
            setTimeout(() => {
                playTone(i);
                n.glowAmount = 1;
            }, delay);
            delay += 1000; 
        });
    } else {
        expectedNodeIndex = 0;
        nodes.forEach(n => { n.hit = false; n.glowAmount = 0; });
        gameState = 'waiting';
        waitStartTime = performance.now();
        demoSequenceTimeout = setTimeout(() => {
            if (gameState === 'waiting') {
                gameState = 'demo';
                playDemoSequence();
            }
        }, 3000);
    }
}

function puzzleComplete() {
    gameState = 'celebrating';
    isDrawing = false;
    currentPath = [];
    puzzlesCompleted++;
    puzzleCountInLevel++;
    streak++;
    updateHUD();
    
    const now = performance.now();
    effects.push({
        type: 'burst',
        startTime: now,
        duration: 500
    });
    
    if (score > highScore) {
        highScore = score;
        try { localStorage.setItem('echo_highscore', highScore); } catch(e){}
        currentHighBeaten = true;
        personalBestSweepTime = now;
    }
    
    setTimeout(() => {
        if (puzzleCountInLevel >= 5) {
            level++;
            puzzleCountInLevel = 0;
            showShareScreen();
        } else {
            startPuzzle();
        }
    }, 1500);
}

function showShareScreen() {
    gameState = 'share';
    const offCanvas = document.createElement('canvas');
    offCanvas.width = 600;
    offCanvas.height = 300;
    const octx = offCanvas.getContext('2d');
    
    octx.fillStyle = '#0a0a0f';
    octx.fillRect(0, 0, 600, 300);
    
    const segmentWidth = 600 / 5;
    octx.lineWidth = 4;
    octx.lineCap = 'round';
    octx.lineJoin = 'round';
    
    for (let p = 0; p < 5; p++) {
        const data = lastPuzzlesData[p] || [];
        if (data.length === 0) continue;
        
        const startX = p * segmentWidth;
        const pwidth = segmentWidth;
        const step = pwidth / data.length;
        
        octx.beginPath();
        octx.moveTo(startX, 150);
        
        for (let i = 0; i < data.length; i++) {
            const q = data[i].quality;
            if (q === 'perfect') octx.strokeStyle = '#EF9F27';
            else if (q === 'good') octx.strokeStyle = '#1D9E75';
            else octx.strokeStyle = '#378ADD'; 
            
            const x = startX + i * step + step/2;
            const y = 150 + Math.sin(i) * 50; 
            
            octx.lineTo(x, y);
            octx.stroke();
            octx.beginPath();
            octx.moveTo(x, y);
        }
        octx.stroke();
    }
    
    octx.fillStyle = 'rgba(255,255,255,0.3)';
    octx.font = '14px sans-serif';
    octx.textAlign = 'right';
    octx.fillText(`Echo - Lvl ${level-1} - Score ${score}`, 580, 280);
    
    const dataUrl = offCanvas.toDataURL('image/png');
    document.getElementById('share-image').src = dataUrl;
    
    const dateStr = new Date().toISOString().split('T')[0];
    try { localStorage.setItem(`echo_daily_${dateStr}`, JSON.stringify(lastPuzzlesData)); } catch(e){}
    
    document.getElementById('share-screen').classList.remove('hidden');
}

function shareResonance() {
    const dataUrl = document.getElementById('share-image').src;
    fetch(dataUrl)
        .then(res => res.blob())
        .then(blob => {
            const file = new File([blob], 'echo-resonance.png', {type: 'image/png'});
            if (navigator.share) {
                navigator.share({
                    title: 'Echo',
                    files: [file]
                }).catch(console.error);
            } else {
                const a = document.createElement('a');
                a.href = dataUrl;
                a.download = 'echo-resonance.png';
                a.click();
            }
        });
}

function nextPuzzleAfterShare() {
    document.getElementById('share-screen').classList.add('hidden');
    lastPuzzlesData = [];
    startPuzzle();
}

function updateHUD() {
    document.getElementById('score').innerText = score;
    const sc = document.getElementById('streak-container');
    if (streak > 0) {
        sc.classList.remove('hidden');
        document.getElementById('streak').innerText = streak;
    } else {
        sc.classList.add('hidden');
    }
    
    const dotsContainer = document.getElementById('level-dots');
    dotsContainer.innerHTML = '';
    for (let i = 0; i < 5; i++) {
        const dot = document.createElement('div');
        dot.className = 'dot';
        if (i < puzzleCountInLevel) dot.classList.add('done');
        else if (i === puzzleCountInLevel && gameState !== 'gameover' && gameState !== 'splash') dot.classList.add('current');
        dotsContainer.appendChild(dot);
    }
}

function hexToRgbA(hex, alpha){
    let c;
    if(/^#([A-Fa-f0-9]{3}){1,2}$/.test(hex)){
        c= hex.substring(1).split('');
        if(c.length== 3){
            c= [c[0], c[0], c[1], c[1], c[2], c[2]];
        }
        c= '0x'+c.join('');
        return 'rgba('+[(c>>16)&255, (c>>8)&255, c&255].join(',')+','+alpha+')';
    }
    return `rgba(239, 159, 39, ${alpha})`;
}

function loop(timestamp) {
    ctx.clearRect(0, 0, width, height);
    drawDailyBackground();
    
    if (personalBestSweepTime > 0) {
        const t = timestamp - personalBestSweepTime;
        if (t < 800) {
            const r = (t / 800) * Math.max(width, height) * 1.5;
            const alpha = 1 - (t / 800);
            ctx.fillStyle = hexToRgbA(pbSweepColor, alpha * 0.3);
            ctx.beginPath();
            ctx.arc(width/2, height/2, r, 0, Math.PI*2);
            ctx.fill();
        } else {
            personalBestSweepTime = 0;
        }
    }
    
    if (edgeGlowStartTime > 0) {
        const t = timestamp - edgeGlowStartTime;
        if (t < 300) {
            const alpha = 1 - (t / 300);
            ctx.strokeStyle = `rgba(239, 159, 39, ${alpha})`;
            ctx.lineWidth = 10;
            ctx.strokeRect(0, 0, width, height);
        } else {
            edgeGlowStartTime = 0;
        }
    }
    
    if (streak >= 3 && nodes.length > 0) {
        ctx.beginPath();
        ctx.moveTo(nodes[0].x, nodes[0].y);
        for(let i=1; i<nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
        const osc = (Math.sin(Date.now() / 500) + 1) / 2; 
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.1 + osc * 0.2})`;
        ctx.lineWidth = 2;
        ctx.stroke();
    }
    
    for (let i = effects.length - 1; i >= 0; i--) {
        const ef = effects[i];
        const t = timestamp - ef.startTime;
        if (t > ef.duration) {
            effects.splice(i, 1);
            continue;
        }
        
        const prog = t / ef.duration;
        if (ef.type === 'ripple') {
            ctx.beginPath();
            ctx.arc(ef.x, ef.y, NODE_RADIUS + prog * (60 - NODE_RADIUS), 0, Math.PI*2);
            ctx.strokeStyle = hexToRgbA(ef.color || '#FFFFFF', 1 - prog);
            ctx.lineWidth = 2;
            ctx.stroke();
        } else if (ef.type === 'burst') {
            nodes.forEach(n => {
                ctx.beginPath();
                ctx.arc(n.x, n.y, NODE_RADIUS + prog * 100, 0, Math.PI*2);
                ctx.fillStyle = `rgba(239, 159, 39, ${(1 - prog) * 0.3})`;
                ctx.fill();
            });
        }
    }
    
    if (currentPath.length > 1) {
        ctx.beginPath();
        ctx.moveTo(currentPath[0].x, currentPath[0].y);
        for(let i=1; i<currentPath.length; i++) ctx.lineTo(currentPath[i].x, currentPath[i].y);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
    }

    nodes.forEach((n, i) => {
        let nodeOpacity = 1;
        if (gameState === 'waiting' || gameState === 'playing') {
            nodeOpacity = 0.3;
            if (n.hit) nodeOpacity = 1;
        }
        
        ctx.beginPath();
        ctx.arc(n.x, n.y, NODE_RADIUS, 0, Math.PI*2);
        ctx.fillStyle = `rgba(26, 26, 46, ${nodeOpacity})`;
        ctx.fill();
        
        if (n.glowAmount > 0) {
            n.glowAmount -= 0.05;
            if (n.glowAmount < 0) n.glowAmount = 0;
            
            ctx.beginPath();
            ctx.arc(n.x, n.y, NODE_RADIUS, 0, Math.PI*2);
            ctx.strokeStyle = `rgba(239, 159, 39, ${n.glowAmount})`;
            ctx.lineWidth = 4;
            ctx.stroke();
            
            ctx.shadowColor = '#EF9F27';
            ctx.shadowBlur = 15 * n.glowAmount;
            ctx.stroke();
            ctx.shadowBlur = 0;
        } else if (n.hit) {
            ctx.beginPath();
            ctx.arc(n.x, n.y, NODE_RADIUS, 0, Math.PI*2);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.lineWidth = 2;
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.arc(n.x, n.y, NODE_RADIUS, 0, Math.PI*2);
            ctx.strokeStyle = `rgba(255, 255, 255, ${0.1 * nodeOpacity})`;
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        
        if (gameState === 'demo' && n.glowAmount > 0) {
            ctx.fillStyle = `rgba(255, 255, 255, ${n.glowAmount})`;
            ctx.font = '16px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(i + 1, n.x, n.y);
        }
    });
    
    if (gameState === 'waiting') {
        const timeWaiting = timestamp - waitStartTime;
        if (timeWaiting < 800) {
            ctx.fillStyle = `rgba(255, 255, 255, ${0.7 * (1 - timeWaiting/800)})`;
            ctx.font = '24px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText("Your Turn", width/2, height/2);
        }
    }
    
    requestAnimationFrame(loop);
}

let dailyWaveCache = null;
function drawDailyBackground() {
    if (dailyWaveCache === null) {
        const dateStr = new Date().toISOString().split('T')[0];
        try {
            const data = localStorage.getItem(`echo_daily_${dateStr}`);
            dailyWaveCache = data ? JSON.parse(data) : false;
        } catch(e) { dailyWaveCache = false; }
    }
    
    if (dailyWaveCache && dailyWaveCache.length > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        
        const stepY = height / dailyWaveCache.length;
        
        dailyWaveCache.forEach((levelData, i) => {
            if(!levelData) return;
            const startY = i * stepY + stepY/2;
            const stepX = width / levelData.length;
            
            ctx.beginPath();
            ctx.moveTo(0, startY);
            
            levelData.forEach((ld, j) => {
                const x = j * stepX + stepX/2;
                const y = startY + (ld.quality === 'perfect' ? -30 : ld.quality === 'good' ? -10 : 20);
                ctx.lineTo(x, y);
            });
            ctx.stroke();
        });
    }
}

window.onload = init;
