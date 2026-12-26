function crystalMesh() {
  const path = [[-.75,-.86],[-.75,.86],[-.27,.86],[-.27,.15],[.32,.86],[.915,.86],
    [.195,.032],[.88,-.86],[.267,-.86],[-.27,-.122],[-.27,-.86]].map(([x,y]) => [x+.36*y,y]);
  const outline = [];
  const pi = Math.PI;
  const bevel = .052;
  const walls = path.map(([x,y],i) => {
    const [bx,by] = path[(i+1)%path.length];
    const len = Math.hypot(x-bx,y-by);
    return [(y-by)/len,(bx-x)/len];
  });
  for (const [i,[x,y]] of path.entries()) {
    const [nx,ny] = walls[(i+walls.length-1)%walls.length];
    const [mx,my] = walls[i];
    const start = Math.atan2(ny,nx);
    const turn = Math.atan2(nx*my-ny*mx,nx*mx+ny*my);
    const radius = turn < 0 ? .008 : -.069;
    const center = (.033-bevel-radius)/(1+nx*mx+ny*my);
    const steps = Math.max(4,Math.ceil(Math.abs(turn)*9));
    for (let j=0;j<=steps;j++) {
      const angle = start+turn*j/steps;
      const dx=Math.cos(angle),dy=Math.sin(angle);
      outline.push([x+center*(nx+mx)+radius*dx,y+center*(ny+my)+radius*dy,dx,dy]);
    }
  }
  // Triangulate the clockwise, concave front contour by clipping one ear at a time.
  const indices = outline.map((_,i) => i);
  const faces = [];
  function side(a,b,c) {
    const [x1,y1]=outline[a], [x2,y2]=outline[b], [x3,y3]=outline[c];
    return (x2-x1)*(y3-y1)-(y2-y1)*(x3-x1);
  }
  while (indices.length>2) {
    const ear=indices.findIndex((b,i)=>{
      const a=indices[(i+indices.length-1)%indices.length], c=indices[(i+1)%indices.length];
      if (side(a,b,c)>=0) return false;
      if (indices.some(k=> k!==a && k!==b && k!==c && side(a,b,k)<=0 && side(b,c,k)<=0 && side(c,a,k)<=0)) return false;
      faces.push(a,b,c);
      return true;
    });
    if (ear<0) throw new Error('Cannot triangulate crystal face');
    indices.splice(ear,1);
  }
  // Share each bevel vertex between adjacent triangles and the two caps.
  const backFace = faces.slice().reverse();
  const data=[], triangles=[];
  const depth=.123, offset=.145;
  for(const sheet of [-1,1]) {
    const bands = [];
    for(const sign of [-1,1]) {
      for(let b=0;b<=10;b++) {
        const arc=(sign===1 ? 10-b : b)*pi/20;
        const width=bevel*Math.sin(arc),z=sign*(depth-bevel+bevel*Math.cos(arc))+sheet*offset;
        const start = data.length/8;
        bands.push(start);
        const sin = Math.sin(arc), normalZ = sign*Math.cos(arc);
        for (const [x,y,nx,ny] of outline) {
          data.push(x+nx*width,y+ny*width,z,nx*sin,ny*sin,normalZ,sheet,sin);
        }
        if (arc===0) for (const i of (sign===1 ? faces : backFace)) triangles.push(start+i);
      }
    }
    for(let j=1;j<bands.length;j++) {
      const a=bands[j-1],b=bands[j];
      for(let k=0;k<outline.length;k++) {
        const next=(k+1)%outline.length;
        triangles.push(a+k,a+next,b+k,a+next,b+next,b+k);
      }
    }
  }
  return {vertices:new Float32Array(data), indices:new Uint16Array(triangles)};
}

function initGlass(canvas,image) {
  const gl = canvas.getContext('webgl',{antialias:true,alpha:true,premultipliedAlpha:true,powerPreference:'low-power'});
  if (!gl) return null;
  const program = gl.createProgram();
  function shader(type,source) {
    const part=gl.createShader(type);
    gl.shaderSource(part,source);
    gl.compileShader(part);
    if (!gl.getShaderParameter(part,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(part));
    gl.attachShader(program,part);
    gl.deleteShader(part);
  }
  shader(gl.VERTEX_SHADER, `
    attribute vec3 pos,norm;
    attribute vec2 material;
    uniform vec3 rotation;
    varying vec3 p,view,normal;
    varying vec2 mat,uv;
    mat3 turn(vec3 angle) {
      vec3 c=cos(angle),s=sin(angle);
      mat3 rx=mat3(1,0,0, 0,c.x,s.x, 0,-s.x,c.x);
      mat3 ry=mat3(c.y,0,-s.y, 0,1,0, s.y,0,c.y);
      mat3 rz=mat3(c.z,s.z,0, -s.z,c.z,0, 0,0,1);
      return rz*rx*ry;
    }
    void main() {
      mat3 model=turn(rotation);
      vec3 world=model*pos;
      const float camera=6.294;
      float depth=camera-world.z;
      gl_Position=vec4(world.xy*4.12,depth*1.25-7.15,depth);
      p=pos;view=vec3(0,0,camera)-world;normal=model*norm;mat=material;
      // Project the ray-traced studio lighting onto the polished faces of the solid.
      vec3 capture=turn(vec3(.2653,.3973,.095))*vec3(pos.xy,.268);
      uv=vec2(.5)+vec2(1.,-1.)*capture.xy*2.289/(camera-capture.z);
    }`);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    uniform vec3 light;
    uniform float sweep;
    uniform sampler2D studio;
    varying vec3 p,view,normal;
    varying vec2 mat,uv;
    float band(float x,float center,float width){float v=(x-center)/width;return exp(-v*v);}
    void main(){
      vec3 n=normalize(normal),v=normalize(view),r=reflect(-v,n);
      float edge=mat.y;
      float fresnel=pow(clamp(1.-abs(dot(n,v)),0.,1.),3.2);
      float wave=light.z+.12*light.x+.075*light.y;
      vec3 ice=vec3(.89,.94,1.), sky=vec3(.34,.62,1.), blue=vec3(.065,.24,.88);
      vec3 ink=vec3(.01,.036,.145);
      float t=p.y-.73*p.x+.20*sin(2.62*p.x+.9*p.y)+wave;
      float m=t+.31*r.y-.27*r.x;
      vec4 bake=texture2D(studio,uv);
      // Suppress the duplicate texture edges only where the arms meet the stem.
      vec2 stem=vec2(p.x-.36*p.y+.27,p.y);
      float upper=length((stem-vec2(.0,.26))/vec2(.145,.31));
      float lower=length((stem-vec2(.0,-.23))/vec2(.145,.29));
      float joint=1.-smoothstep(.66,1.,min(upper,lower));
      vec3 base=mix(ink+.23*blue,bake.rgb,bake.a);
      base=mix(base,ink+blue*(.19+.27*abs(p.y)),joint);
      float across=p.x-.4*p.y+.42*r.y+.13*r.x+wave;
      float reflection=.57*band(m,-.74,.39)+.65*band(m,.82,.34);
      vec3 body=base*vec3(.94,.975,.99);
      body+=blue*(.015+.075*reflection)+sky*.067*band(across,.71,.18);
      body+=ice*(.062*band(m,.48,.135)+.017*band(m,.54,.026)+.045*band(m,-.47,.097));
      float k=r.x*1.34+r.y*.77+.38*p.x+.85*p.y+.27*sin(p.x*4.6+p.y*.9)+wave;
      float env=band(k,.79,.45)+.8*band(k,-.93,.34)+.7*band(k,-.13,.13);
      vec3 sides=mix(ink,base,.58)+blue*.06+sky*(.11+.21*env+.09*band(k,.55,.23));
      sides+=ice*(.34*band(k,.71,.115)+.31*band(k,-.94,.18)+.28*band(k,-.04,.078));
      float streak=.5+.5*sin(3.7*t+.55+mat.x*.36);
      sides+=ice*(.18*streak+.018)*band(p.z,mat.x*.145,.056);
      vec3 result=mix(body,sides,smoothstep(.0,.94,edge));
      result+=ice*(.195*band(edge,.47,.087)+.12*band(edge,.89,.068))*(.31+env);
      result+=sky*(.13*fresnel+.06*band(edge,.72,.06));
      result+=ice*.04*exp(-4.*dot(p.xy-light.xy,p.xy-light.xy));
      float gloss=p.x-.68*p.y-sweep;
      result+=ice*(.23*band(gloss,0.,.18)+.085*band(gloss,.24,.056))*(1.-edge);
      result*=.94+.06*mat.x;
      // Lift only deep reflections, leaving the bright glass edges intact.
      float shadow=1.-smoothstep(.05,.41,result.g);
      result+=vec3(.046,.135,.295)*shadow;
      // Two studio strips reflected across the face and the polished bevel.
      float strip=p.y-.42*p.x+.13*sin(3.*p.x)+wave+.22*(r.y-r.x);
      float key=band(strip,.47,.17);
      float fill=band(strip,-.78,.14);
      float face=1.-smoothstep(.0,.8,edge);
      result+=face*(sky*(.24*key+.19*fill)+ice*(.17*band(strip,.53,.046)+.1*band(strip,-.72,.031)));
      float rim=band(edge,.52,.19)+.55*band(edge,.91,.105);
      result+=ice*rim*(.09+.22*env+.23*(key+fill));
      result+=sky*.22*fresnel*env;
      gl_FragColor=vec4(result,1.);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
  const mesh=crystalMesh();
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
  for (const [name,offset] of [['pos',0],['norm',3],['material',6]]) {
    const attr=gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr,offset===6 ? 2 : 3,gl.FLOAT,false,32,offset*4);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.frontFace(gl.CW);
  gl.enable(gl.CULL_FACE);
  const sheetLength = mesh.indices.length / 2;
  const sheetBytes = sheetLength * mesh.indices.BYTES_PER_ELEMENT;
  const rotation=gl.getUniformLocation(program,'rotation');
  const light=gl.getUniformLocation(program,'light');
  const sweep=gl.getUniformLocation(program,'sweep');
  let size=0;
  return (resolution,x,y,z,t,mx,my,shine) => {
    if (size!==resolution) {
      size=resolution;
      canvas.width=canvas.height=size;
      gl.viewport(0,0,size,size);
    }
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(rotation,x,y,z);
    gl.uniform3f(light,mx,-my,t);
    gl.uniform1f(sweep,shine);
    // Draw the nearer sheet first so the depth test skips the hidden surface.
    gl.drawElements(gl.TRIANGLES,sheetLength,gl.UNSIGNED_SHORT,sheetBytes);
    gl.drawElements(gl.TRIANGLES,sheetLength,gl.UNSIGNED_SHORT,0);
  };
}

export function initStudio(art) {
  const canvas = art.querySelector('canvas');
  const crystal = art.querySelector('.crystal');
  const image = art.querySelector('img');
  const control = art.querySelector('button');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const listen = (target, type, handler) => target.addEventListener(type, handler, {signal: events.signal});
  const clamp = value => Math.max(-1,Math.min(1,value));
  const degree = Math.PI / 180;
  let renderer = null, initialized = false, resolution = 0;
  let paused = reduced.matches, visible = false;
  let frame = null, last = 0, glint = null, keyTimer = null;
  let x = 0, y = 0, targetX = 0, targetY = 0;
  let drag = null, moved = false;

  function draw(shine = 2.3) {
    const pitch = y * 5 * degree, yaw = x * 8 * degree;
    if (renderer) {
      renderer(resolution,.2653+pitch,.3973+yaw,.095-.012*x,.07*x,x,y,shine);
    } else {
      crystal.style.transform = x || y ? 'perspective(1100px) rotateY('+yaw+'rad) rotateX('+pitch+'rad)' : '';
    }
  }
  function active() {
    return visible && !paused && !document.hidden;
  }
  function schedule() {
    if (frame === null && active()) frame = requestAnimationFrame(tick);
  }
  function aim(horizontal,vertical) {
    clearTimeout(keyTimer);
    targetX = clamp(horizontal);
    targetY = clamp(vertical);
    if (x !== targetX || y !== targetY) schedule();
  }
  function tick(now) {
    frame = null;
    const dt = last ? Math.min(64,now-last) : 16;
    const blend = 1-Math.exp(-dt * (drag ? .025 : .018));
    x += (targetX-x)*blend;
    y += (targetY-y)*blend;
    if (Math.abs(targetX-x) < .002) x = targetX;
    if (Math.abs(targetY-y) < .002) y = targetY;
    const progress = glint === null ? 1 : Math.min(1,Math.max(0,now-glint)/460);
    if (progress === 1) glint = null;
    draw(-1.65+3.3*progress);
    // A stationary pointer should cost exactly as much as an untouched logo.
    const moving = x !== targetX || y !== targetY || glint !== null;
    last = moving ? now : 0;
    if (moving) schedule();
  }
  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = glint = null;
    clearTimeout(keyTimer);
    if (drag && control.hasPointerCapture(drag.id)) control.releasePointerCapture(drag.id);
    drag = null;
    control.classList.remove('dragging');
    for (const animation of crystal.getAnimations()) animation.cancel();
    x = y = targetX = targetY = last = 0;
  }
  function sync() {
    if (!visible || document.hidden) {
      stop();
      return;
    }
    if (paused) {
      art.classList.remove('live');
      art.classList.add('fallback');
      crystal.style.transform = '';
      return;
    }
    if (!resolution || !image.complete || !image.naturalWidth) return;
    if (!initialized) {
      initialized = true;
      try { renderer = initGlass(canvas,image); }
      catch (error) { console.warn('Using the pre-rendered logo',error); }
    }
    draw();
    art.classList.toggle('fallback',!renderer);
    art.classList.toggle('live',Boolean(renderer));
  }
  function setPaused(value) {
    paused = value;
    control.disabled = paused;
    if (paused) stop();
    sync();
  }

  listen(control,'pointerdown',event=>{
    if (!active() || drag || event.button !== 0 || !event.isPrimary) return;
    moved = false;
    control.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId,left:event.clientX,top:event.clientY,x,y,
      width:control.clientWidth,height:control.clientHeight};
    control.classList.add('dragging');
    aim(x,y);
  });
  listen(control,'pointermove',event=>{
    if (!active() || !event.isPrimary) return;
    if (drag) {
      if (event.pointerId !== drag.id) return;
      const dx = event.clientX-drag.left, dy = event.clientY-drag.top;
      if (!moved && Math.hypot(dx,dy) <= 5) return;
      moved = true;
      aim(drag.x+dx*2.6/drag.width,drag.y+dy*2.6/drag.height);
    } else if (event.pointerType === 'mouse') {
      aim((event.offsetX/control.clientWidth-.5)*1.36,(event.offsetY/control.clientHeight-.5)*1.36);
    }
  });
  listen(control,'pointerleave',()=>{if (!drag) aim(0,0);});
  function release(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    control.classList.remove('dragging');
    if (moved) art.classList.add('explored');
    aim(0,0);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(control,type,release);
  listen(control,'click',event=>{
    if (!active() || (moved && event.detail)) return;
    if (renderer) {
      glint = performance.now();
      schedule();
    } else {
      crystal.animate([{scale:1},{scale:1.016},{scale:1}],{duration:320,easing:'ease-in-out'});
    }
  });
  listen(control,'keydown',event=>{
    if (!active() || drag || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    art.classList.add('explored');
    aim(event.key === 'ArrowLeft' ? -.78 : .78,0);
    keyTimer = setTimeout(()=>aim(0,0),160);
  });
  listen(canvas,'webglcontextlost',event=>{
    event.preventDefault();
    renderer = null;
    glint = null;
    art.classList.replace('live','fallback');
    draw();
  });
  listen(canvas,'webglcontextrestored',()=>{initialized=false;sync();});
  listen(reduced,'change',()=>setPaused(reduced.matches));
  listen(document,'visibilitychange',sync);
  const resize = new ResizeObserver(([entry])=>{
    const size = Math.round(entry.contentRect.width*Math.min(1.5,devicePixelRatio));
    resolution = Math.min(900,size);
    if (resolution) sync();
  });
  resize.observe(canvas);
  const intersection = new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
  intersection.observe(art);
  if (!image.complete) listen(image,'load',sync);
  setPaused(paused);
  return () => {
    events.abort();
    resize.disconnect();
    intersection.disconnect();
    stop();
  };
}
