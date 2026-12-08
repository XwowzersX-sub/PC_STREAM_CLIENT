const $ = id => document.getElementById(id);
const statusEl = $("status"), message = $("message"), video = $("video");
let ws, pc, dataChannel;
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
function setStatus(s){ statusEl.textContent=s; }
function hashPin(pin){ return crypto.subtle.digest("SHA-256", new TextEncoder().encode(pin)).then(buf => [...new Uint8Array(buf)].map(x=>x.toString(16).padStart(2,"0")).join("")); }
function send(obj){ if(ws?.readyState===WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
function cleanup(){ pc?.close(); pc=null; dataChannel=null; video.srcObject=null; $("fullscreen").disabled=true; }
async function connect(){
  cleanup();
  const roomId=$("room").value.trim(), pin=$("pin").value.trim();
  if(!roomId || pin.length<4){ message.textContent="Enter the room code and PIN."; return; }
  message.textContent="Connecting securely…"; setStatus("Connecting");
  const protocol=location.protocol==="https:"?"wss:":"ws:";
  ws=new WebSocket(`${protocol}//${location.host}/signal`);
  ws.onopen=async()=>send({type:"viewer-join",roomId,pinHash:await hashPin(pin)});
  ws.onmessage=async ev=>{
    const m=JSON.parse(ev.data);
    if(m.type==="error"){message.textContent=m.message;setStatus("Error");return;}
    if(m.type==="joined"){message.textContent="Paired. Waiting for the PC video…";setStatus("Paired");return;}
    if(m.type==="offer"){
      pc=new RTCPeerConnection(rtcConfig);
      pc.ontrack=e=>{video.srcObject=e.streams[0];$("quality").textContent="Live";$("fullscreen").disabled=false;message.textContent="Connected. Your PC is streaming.";setStatus("Live");};
      pc.onicecandidate=e=>{if(e.candidate)send({type:"candidate",candidate:e.candidate});};
      pc.ondatachannel=e=>{dataChannel=e.channel;dataChannel.onopen=()=>message.textContent="Connected. Keyboard and mouse input channel ready.";};
      await pc.setRemoteDescription(m.description);
      const answer=await pc.createAnswer(); await pc.setLocalDescription(answer);
      send({type:"answer",description:pc.localDescription});
    } else if(m.type==="candidate" && pc){try{await pc.addIceCandidate(m.candidate);}catch(e){console.warn(e);}}
    else if(m.type==="host-disconnected"){cleanup();setStatus("Offline");message.textContent="The PC host disconnected.";}
  };
  ws.onerror=()=>{setStatus("Error");message.textContent="Could not reach the signaling service.";};
  ws.onclose=()=>{if(statusEl.textContent!=="Live")setStatus("Disconnected");};
}
$("connect").addEventListener("click",connect);
$("fullscreen").addEventListener("click",()=>video.requestFullscreen?.());
document.addEventListener("keydown",e=>{if(!dataChannel||dataChannel.readyState!=="open"||e.target.matches("input"))return;e.preventDefault();dataChannel.send(JSON.stringify({type:"key",key:e.key,down:true}));});
document.addEventListener("keyup",e=>{if(dataChannel?.readyState==="open"&&!e.target.matches("input"))dataChannel.send(JSON.stringify({type:"key",key:e.key,down:false}));});
video.addEventListener("mousemove",e=>{if(dataChannel?.readyState==="open")dataChannel.send(JSON.stringify({type:"pointer",x:e.offsetX/video.clientWidth,y:e.offsetY/video.clientHeight}));});
video.addEventListener("mousedown",e=>{if(dataChannel?.readyState==="open")dataChannel.send(JSON.stringify({type:"button",button:e.button,down:true}));});
video.addEventListener("mouseup",e=>{if(dataChannel?.readyState==="open")dataChannel.send(JSON.stringify({type:"button",button:e.button,down:false}));});
