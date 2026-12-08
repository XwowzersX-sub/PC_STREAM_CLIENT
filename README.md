# PC Stream Client

Browser client and signaling service for a personal Windows PC streaming project.

## Current MVP status
- Express serves the browser UI and health endpoint.
- WebSocket signaling pairs one host and one viewer using a temporary room ID and a PIN hash.
- WebRTC is intended to carry the desktop video directly between the Windows host and browser.
- Browser input messages are scaffolded; OS-level input injection and robust ICE/TURN fallback are not yet complete.

## Run locally
```bash
npm install
npm start
```
Open http://localhost:10000. Set `PORT` as needed.

## Render
Create a Node web service from this repository:
- Build: `npm install`
- Start: `npm start`
- Health check: `/health`
- Region: choose one close to your PC and viewers.

Render provides HTTPS/WSS at the edge. The media path is WebRTC peer-to-peer; the signaling server is not a video relay. A production deployment needs a TURN relay for restrictive networks, plus stronger session lifecycle and abuse controls.

## Security notes
- Do not expose RDP/VNC or arbitrary shell access to the internet.
- Use a unique PIN for each host session and never reuse an account password.
- Signaling uses TLS when deployed behind Render HTTPS.
- Add TURN credentials, rate limits, connection quotas, and explicit host approval before public use.
