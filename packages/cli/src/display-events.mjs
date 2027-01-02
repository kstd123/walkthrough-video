// Minimal X11 DAMAGE subscription for our own temporary Xvfb server.
// No ambient DISPLAY, TCP, user Xauthority or general-purpose X client.
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';

function setup(auth) {
  // xvfb-run creates exactly one MIT-MAGIC-COOKIE-1 entry.
  const entry=readFileSync(auth);
  let pos=2;
  function field() {
    const n=entry.readUInt16BE(pos);
    pos+=2;
    const start=pos;
    pos+=n;
    return entry.subarray(start,pos);
  }
  field(); field();
  const name=field(), cookie=field();
  if (name.toString()!=='MIT-MAGIC-COOKIE-1' || cookie.length!==16)
    throw Error('Missing temporary display credentials');
  const packet=Buffer.alloc(48);
  packet[0]=0x6c; // little-endian X11 protocol
  packet[2]=11;
  packet[6]=name.length;
  packet[8]=cookie.length;
  name.copy(packet,12);
  cookie.copy(packet,32);
  return packet;
}

export function subscribe({display,auth,scratch},changed) {
  if(!/^:\d+$/.test(display) || !/^\/tmp\/wv-x-\w+$/.test(scratch) ||
      !auth.startsWith(scratch+'/') || auth.includes('..')) throw Error('Expected private display');
  const hello=setup(auth);
  const socket=createConnection('/tmp/.X11-unix/X'+display.slice(1));
  let pending=Buffer.alloc(0), state='setup', root, resource, opcode, event, stopped=false;
  socket.on('connect',()=>socket.write(hello));
  socket.on('close',()=>{if(!stopped) throw Error('Private display disconnected');});
  socket.on('data',data=>{
    pending=pending.length?Buffer.concat([pending,data]):data;
    while(pending.length>=8) {
      const length=state==='setup'?8+4*pending.readUInt16LE(6):32;
      if(pending.length<length) return;
      const packet=pending.subarray(0,length);
      pending=pending.subarray(length);
      if (state==='ready') {
        if(packet[0]!==event) throw Error('Unexpected private display event');
        if(!(packet[1]&128)) changed();
        continue;
      }
      if(packet[0]!==1) throw Error('Private display setup rejected');
      if(state==='setup') {
        resource=packet.readUInt32LE(12)|1;
        const vendor=(packet.readUInt16LE(24)+3)&~3;
        root=packet.readUInt32LE(40+vendor+8*packet[29]);
        // QueryExtension("DAMAGE")
        socket.write(Buffer.from([98,0,4,0,6,0,0,0,68,65,77,65,71,69,0,0]));
        state='extension';
      } else if(state==='extension') {
        if(!packet[8]) throw Error('Xvfb DAMAGE extension unavailable');
        opcode=packet[9];
        event=packet[10];
        socket.write(Buffer.from([opcode,0,3,0,1,0,0,0,1,0,0,0])); // QueryVersion(1,1)
        state='version';
      } else {
        if(packet.readUInt32LE(8)!==1) throw Error('Unsupported DAMAGE version');
        const create=Buffer.alloc(16);
        create[0]=opcode;
        create[1]=1; // DamageCreate, RawRectangles on the private screen
        create[2]=4;
        create.writeUInt32LE(resource,4);
        create.writeUInt32LE(root,8);
        state='ready';
        socket.write(create,changed);
      }
    }
  });
  return ()=>{stopped=true;socket.destroy();};
}
