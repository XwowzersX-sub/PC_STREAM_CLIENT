const $ = id => document.getElementById(id);
const statusEl = $("status"), message = $("message"), video = $("video");
let ws, pc, dataChannel;
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

function setStatus(s){ statusEl.textContent=s; }
function hashPin(pin){ return crypto.subtle.digest("SHA-256", new TextEncoder().encode(pin)).then(buf => [...new Uint8Array(buf)].map(x=>x.toString(16).padStart(2,"0")).join("")); }
function send(obj){ if(ws?.readyState===WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
function sendInput(obj){ if(dataChannel?.readyState==="open") dataChannel.send(JSON.stringify(obj)); }

function cleanup(){
  if(document.pointerLockElement===video) document.exitPointerLock();
  pc?.close(); pc=null; dataChannel=null; video.srcObject=null;
  $("fullscreen").disabled=true;
  $("capture").disabled=true;
  $("capture").textContent="Click video to capture mouse";
}
function connected(){return dataChannel?.readyState==="open";}
function savePairing(){
  try { localStorage.setItem("pcstream-room", $("room").value.trim()); localStorage.setItem("pcstream-pin", $("pin").value); } catch {}
}
try {
  $("room").value = localStorage.getItem("pcstream-room") || "";
  $("pin").value = localStorage.getItem("pcstream-pin") || "";
} catch {}
$("room").addEventListener("input", savePairing);
$("pin").addEventListener("input", savePairing);
async function connect(){
  cleanup();
  const roomId=$("room").value.trim(), pin=$("pin").value.trim();
  savePairing();
  if(!roomId || pin.length<4){ message.textContent="Enter the room code and PIN."; return; }
  message.textContent="Connecting securely…"; setStatus("Connecting");
  const protocol=location.protocol==="https:"?"wss:":"ws:";
  ws=new WebSocket(protocol+"//"+location.host+"/signal");
  ws.onopen=async()=>send({type:"viewer-join",roomId,pinHash:await hashPin(pin)});
  ws.onmessage=async ev=>{
    const m=JSON.parse(ev.data);
    if(m.type==="error"){message.textContent=m.message;setStatus("Error");return;}
    if(m.type==="joined"){message.textContent="Paired. Waiting for the PC video…";setStatus("Paired");return;}
    if(m.type==="offer"){
      pc=new RTCPeerConnection(rtcConfig);
      pc.ontrack=e=>{
        video.srcObject=e.streams[0];
        video.play().catch(()=>{});
        $("quality").textContent="Live";
        $("fullscreen").disabled=false;
        $("capture").disabled=false;
        message.textContent="Video connected. Click the video to capture your mouse.";
        setStatus("Live");
      };
      pc.onicecandidate=e=>{if(e.candidate)send({type:"candidate",candidate:e.candidate});};
      pc.ondatachannel=e=>{
        dataChannel=e.channel;
        dataChannel.onopen=()=>message.textContent="Connected. Click the video to capture your mouse; press Esc to release it.";
      };
      await pc.setRemoteDescription(m.description);
      const answer=await pc.createAnswer(); await pc.setLocalDescription(answer);
      send({type:"answer",description:pc.localDescription});
    } else if(m.type==="candidate" && pc){try{await pc.addIceCandidate(m.candidate);}catch(e){console.warn(e);}}
    else if(m.type==="host-disconnected"){cleanup();setStatus("Offline");message.textContent="The PC host disconnected. Your pairing details are saved.";}
  };
  ws.onerror=()=>{setStatus("Error");message.textContent="Could not reach the signaling service.";};
  ws.onclose=()=>{cleanup();if(statusEl.textContent!=="Offline")setStatus("Disconnected");message.textContent="Disconnected. Your room code and PIN are saved; press Connect to reconnect.";};
}

const keyMap = {
  Space:0x20, Enter:0x0D, NumpadEnter:0x0D, Tab:0x09, Backspace:0x08,
  Escape:0x1B, Delete:0x2E, Insert:0x2D, Home:0x24, End:0x23,
  PageUp:0x21, PageDown:0x22, ArrowLeft:0x25, ArrowUp:0x26,
  ArrowRight:0x27, ArrowDown:0x28, ShiftLeft:0xA0, ShiftRight:0xA1,
  ControlLeft:0xA2, ControlRight:0xA3, AltLeft:0xA4, AltRight:0xA5,
  MetaLeft:0x5B, MetaRight:0x5C, CapsLock:0x14, NumLock:0x90,
  ScrollLock:0x91, PrintScreen:0x2C, Pause:0x13, ContextMenu:0x5D,
  Backquote:0xC0, Minus:0xBD, Equal:0xBB, BracketLeft:0xDB,
  BracketRight:0xDD, Backslash:0xDC, Semicolon:0xBA, Quote:0xDE,
  Comma:0xBC, Period:0xBE, Slash:0xBF, NumpadAdd:0x6B,
  NumpadSubtract:0x6D, NumpadMultiply:0x6A, NumpadDivide:0x6F
};
function virtualKey(code){
  if(/^Key[A-Z]$/.test(code)) return code.charCodeAt(3);
  if(/^Digit[0-9]$/.test(code)) return code.charCodeAt(5);
  if(/^Numpad[0-9]$/.test(code)) return 0x60+Number(code.slice(6));
  if(/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return 0x70+Number(code.slice(1))-1;
  return keyMap[code] ?? null;
}
const pressedRemoteKeys = new Map();
function releaseRemoteKeys(){
  for(const [code,vk] of pressedRemoteKeys){
    sendInput({type:"key",vk,down:false});
  }
  pressedRemoteKeys.clear();
}
document.addEventListener("keydown",e=>{
  if(!connected() || document.pointerLockElement!==video) return;
  const vk=virtualKey(e.code);
  if(vk===null) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if(!pressedRemoteKeys.has(e.code)) pressedRemoteKeys.set(e.code,vk);
  sendInput({type:"key",vk,down:true});
},true);
document.addEventListener("keyup",e=>{
  const vk=pressedRemoteKeys.get(e.code);
  if(vk===undefined) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  sendInput({type:"key",vk,down:false});
  pressedRemoteKeys.delete(e.code);
},true);
// Never leave Ctrl, Alt, Shift, or the Windows key held if focus or mouse capture is lost.
document.addEventListener("pointerlockchange",()=>{
  if(document.pointerLockElement!==video) releaseRemoteKeys();
});
window.addEventListener("blur",releaseRemoteKeys);
document.addEventListener("visibilitychange",()=>{
  if(document.hidden) releaseRemoteKeys();
});

// Treat the video as a display surface, never as a playback toggle.
video.addEventListener("click", async e=>{
  e.preventDefault();
  e.stopPropagation();
  if(!connected()) return;
  // Both browser permissions are requested directly from the user's click.
  // Fullscreen the video, then lock the pointer so the click is the only setup step.
  const fullscreenRequest = document.fullscreenElement
    ? Promise.resolve()
    : (video.requestFullscreen ? video.requestFullscreen() : Promise.reject(new Error("Fullscreen is not supported by this browser.")));
  let pointerRequest;
  try { pointerRequest = video.requestPointerLock(); }
  catch(err) { pointerRequest = Promise.reject(err); }
  const results = await Promise.allSettled([fullscreenRequest, Promise.resolve(pointerRequest)]);
  if(results[0].status==="rejected" && results[1].status==="rejected"){
    message.textContent="Fullscreen and mouse capture were blocked. Try clicking the video again.";
  } else if(results[1].status==="rejected"){
    message.textContent="Fullscreen started, but mouse capture was blocked. Click the screen again to capture it.";
  }
});
video.addEventListener("dblclick", e=>{e.preventDefault();e.stopPropagation();});
video.addEventListener("pause", ()=>{
  // Chromium can sometimes toggle playback when the video surface is clicked.
  // Immediately resume while a live stream is attached.
  if(video.srcObject && !video.ended) video.play().catch(()=>{});
});
video.addEventListener("contextmenu",e=>{if(document.pointerLockElement===video)e.preventDefault();});
document.addEventListener("pointerlockchange",()=>{
  const locked=document.pointerLockElement===video;
  $("capture").textContent=locked?"Mouse captured · Esc to release":"Click video to capture mouse";
  if(locked) message.textContent="Mouse captured. Keyboard and mouse are being sent to your PC. Press Esc to release.";
  else if(connected()) message.textContent="Mouse released. Click the video to capture it again.";
});
document.addEventListener("mousemove",e=>{
  if(document.pointerLockElement===video && connected() && (e.movementX||e.movementY)){
    sendInput({type:"pointer",dx:e.movementX,dy:e.movementY});
  }
});
document.addEventListener("mousedown",e=>{
  if(document.pointerLockElement===video && connected() && [0,1,2].includes(e.button)){
    e.preventDefault();sendInput({type:"button",button:e.button,down:true});
  }
});
document.addEventListener("mouseup",e=>{
  if(document.pointerLockElement===video && connected() && [0,1,2].includes(e.button)){
    e.preventDefault();sendInput({type:"button",button:e.button,down:false});
  }
});
document.addEventListener("wheel",e=>{
  if(document.pointerLockElement===video && connected()){
    e.preventDefault();sendInput({type:"wheel",delta:-Math.sign(e.deltaY)*120});
  }
},{passive:false});

$("connect").addEventListener("click",connect);
$("fullscreen").addEventListener("click",()=>{
  if(!document.fullscreenElement) video.requestFullscreen?.();
});
$("capture").addEventListener("click",()=>{
  if(connected()){
    if(!document.fullscreenElement) video.requestFullscreen?.();
    video.requestPointerLock?.();
  }
});
