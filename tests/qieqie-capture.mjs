// Capture only the WebGL canvas from the actual /MMD Manual JSON viewer.
import { browserTools, ready, duration } from "./helpers/studio.mjs";
import { qieqieOutput } from "./helpers/physics-timing.mjs";
import { createServer } from "vite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { spawn } from "node:child_process";
import { once } from "node:events";
const dir="test-results/qieqie-full/";
const output=dir+(process.env.CAPTURE_DIR??qieqieOutput)+"/";
const bake=process.env.BAKE_DIR??qieqieOutput+"/stage";
const timing=resolve(dir,bake,"timing.json");
const stable=existsSync(timing)&&Boolean(JSON.parse(readFileSync(timing)).filter);
const scale=stable?2:1;
const ff=process.env.FFMPEG??"test-results/stage1/tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe";
const part=Number(process.argv[2]??0);
const cuts=[0,1920,3840,5762];
if(![0,1,2].includes(part))throw Error("Supply a part number from 0 to 2");
const preview=process.argv.slice(3).map(Number);
const rows=JSON.parse(gunzipSync(readFileSync(dir+"solved"+part+".json.gz")));
const count=Number(process.env.CAPTURE_FRAMES??rows.length);
if(!Number.isInteger(count)||count<1||count>rows.length)throw Error("Invalid capture length");
if(count!==rows.length&&!process.env.CAPTURE_DIR)throw Error("Supply a separate CAPTURE_DIR for short captures");
mkdirSync(output,{recursive:true});
const server=await createServer({server:{host:"127.0.0.1",port:5340+part,hmr:false,watch:null}});
let browser,encoder;
try {
  await server.listen();
  browser=await browserTools().chromium.launch({channel:"chrome",args:[
    "--enable-gpu","--ignore-gpu-blocklist","--enable-unsafe-swiftshader",
    "--disable-background-timer-throttling","--disable-renderer-backgrounding"
  ]});
  const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:scale});
  page.on("pageerror",e=>console.error(e));
  page.on("console",e=>{if(e.type()==="error")console.error(e.text().slice(0,170));});
  await page.route("**/api/**",r=>r.fulfill({json:{user:null}}));
  await page.route("**/capture/*",r=>{
    const file=r.request().url().split("/").at(-1);
    if(!["camera.json","secondary.json","secondary.bin","framing.json"].includes(file))return r.abort();
    const sub=file.startsWith("secondary")?bake:
      file==="framing.json"?(stable?dirname(bake):"hz180"):".";
    return r.fulfill({path:resolve(dir,sub,file),contentType:"application/octet-stream"});
  });
  await page.goto(server.resolvedUrls.local[0]+"MMD");
  await ready(page);
  await page.getByRole("button",{name:"Cyrene",exact:true}).click();
  await page.waitForSelector("[data-model=cyrene]");
  await page.evaluate(()=>window.__mmdQaProgress(0));
  await page.getByLabel("Motion JSON file").setInputFiles(resolve(dir+"Cyrene-Qieqie.json"));
  await duration(page,5761/30);
  await page.waitForLoadState("networkidle");
  const gpu=await page.evaluate(async ({fixed,stable,scale})=>{
    const T=await import("/tests/helpers/stage-three.mjs");
    const {isHem,hemShader}=await import("/tests/helpers/hem-contact.mjs");
    const read=async n=>(await fetch("/capture/"+n)).json();
    const centers=await read("camera.json");
    const framing=fixed?centers.map(()=>fixed):await read("framing.json");
    const indices=await read("secondary.json");
    const cache=new Float32Array(await (await fetch("/capture/secondary.bin")).arrayBuffer());
    const stride=indices.length*7;
    const points=["頭","下半身","上半身2",...["左","右"].flatMap(s=>["腕","ひじ","手首","中指３","ひざD","足首D","足先EX"].map(n=>s+n))];
    let gpu,shadows;
    window.__mmdQaCapture(0,({mesh,scene,renderer,camera})=>{
      if(!mesh.visible)throw Error("Cyrene hidden");
      const gl=renderer.getContext(),ext=gl.getExtension("WEBGL_debug_renderer_info");
      gpu=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):"unknown";
      mesh.frustumCulled=false;
      for(const m of mesh.material){
        m.emissiveIntensity=.55;
        // Hidden PMX variants and empty texels must not mask the veil.
        if(m.opacity===0)m.visible=false;
        if(m.transparent)m.alphaTest=.01;
        if(m.name.includes("衣後紗"))m.depthWrite=false;
        if(stable && isHem(m.name)){
          m.onBeforeCompile=hemShader;
          m.needsUpdate=true;
        }
      }
      // Paint an uncluttered twilight cyclorama, without an opaque plane
      // through the heels. The two contact shadows follow the ankle bones.
      for(const item of [...scene.children]){
        if(item.isLight||item.geometry?.type==="PlaneGeometry")scene.remove(item);
      }
      const sky=new T.HemisphereLight(0xfff8ff,0xc3bdef,.8);
      const key=new T.DirectionalLight(0xfff6eb,1.06);
      key.position.set(-15,26,34);
      const rim=new T.DirectionalLight(0xa0deff,1.08);
      rim.position.set(18,14,-22);
      scene.add(sky,key,rim,new T.AmbientLight(0xffedff,.27));
      const back=document.createElement("canvas"); back.width=1920;back.height=1080;
      const ctx=back.getContext("2d");
      const g=ctx.createLinearGradient(0,0,0,1080);
      for(const [u,color] of [[0,"#0d1029"],[.51,"#273261"],[.77,"#55507b"],[.84,"#66688a"],[1,"#2a3156"]])g.addColorStop(u,color);
      ctx.fillStyle=g;ctx.fillRect(0,0,1920,1080);
      function glow(x,y,r,color){
        const g=ctx.createRadialGradient(x,y,0,x,y,r);
        g.addColorStop(0,color);g.addColorStop(1,"transparent");
        ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
      }
      glow(350,670,800,"#3886ac63");glow(1570,530,800,"#8d559544");
      let seed=1637;
      const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
      for(let i=0;i<480;i++){
        const x=rand()*1920,y=rand()*825,r=rand()**5*1.65+.32;
        if(r>1.4)glow(x,y,10*r,"#a8daff47");
        ctx.fillStyle="rgba(222,234,255,"+(.15+rand()*.68)+")";
        ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
      }
      const tex=new T.CanvasTexture(back);tex.colorSpace=T.SRGBColorSpace;
      scene.background=tex;
      const shade=document.createElement("canvas"); shade.width=shade.height=128;
      const c=shade.getContext("2d"),fall=c.createRadialGradient(64,64,0,64,64,64);
      fall.addColorStop(0,"#090a24");fall.addColorStop(.46,"#090a2466");fall.addColorStop(1,"#090a2400");
      c.fillStyle=fall;c.fillRect(0,0,128,128);
      const shadowMap=new T.CanvasTexture(shade);
      shadows=["左足首D","右足首D","下半身"].map((name,i)=>{
        const o=new T.Sprite(new T.SpriteMaterial({map:shadowMap,transparent:true,depthWrite:false}));
        o.scale.set(i===2?12:4.2,i===2?1.15:.52,1);
        o.renderOrder=-100;
        scene.add(o);
        return [o,mesh.skeleton.getBoneByName(name)];
      });
    });
    // Supersample thin hair, chain links and transparent texture edges. Resolve
    // the current frame before JPEG encoding, without blending adjacent poses.
    const hd=document.createElement("canvas");
    hd.width=1920;hd.height=1080;
    const resolveFrame=hd.getContext("2d",{alpha:false});
    window.drawFrame=f=>{
      if(f>=cache.length/stride)throw Error("Missing secondary simulation at "+f);
      const canvas=window.__mmdQaCapture(f/5761,({mesh,camera})=>{
        let offset=f*stride;
        for(const index of indices){
          const b=mesh.skeleton.bones[index];
          b.position.fromArray(cache,offset);
          b.quaternion.fromArray(cache,offset+3).normalize();
          offset+=7;
        }
        mesh.updateMatrixWorld(true);
        const [x,z]=centers[f];
        camera.fov=framing[f];camera.updateProjectionMatrix();
        camera.position.set(x,4.2,z+82);
        camera.lookAt(x,1,z);
        for(const [i,[o,b]] of shadows.entries()){
          b.getWorldPosition(o.position);
          o.material.opacity=i===2?.38:Math.max(0,.73-.19*(o.position.y+8.85));
          o.position.y=-10.7;
          o.position.z-=2.5;
        }
      });
      if(canvas.width!==hd.width*scale||canvas.height!==hd.height*scale){
        throw Error("Unexpected canvas resolution");
      }
      if(scale===2)resolveFrame.drawImage(canvas,0,0,hd.width,hd.height);
      return [(scale===2?hd:canvas).toDataURL("image/jpeg",.975).split(",")[1],window.__mmdQaBones(points)];
    };
    return gpu;
  },{fixed:Number(process.env.FIXED_FOV),stable,scale});
  console.log("Renderer:",gpu);
  const frames=preview.length?preview:Array.from({length:count},(_,i)=>cuts[part]+i);
  if(!preview.length){
    encoder=spawn(ff,["-loglevel","error","-y","-f","image2pipe","-framerate","30","-vcodec","mjpeg","-i","pipe:0",
      "-vf","scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p",
      "-colorspace","bt709","-color_primaries","bt709","-color_trc","bt709","-c:v","libx264","-preset","veryfast","-crf","15","-threads","4","-video_track_timescale","15360",output+"part"+part+".mp4"],{stdio:["pipe","ignore","inherit"]});
  }
  const start=performance.now();
  let peak=0;
  for(const f of frames){
    const [base64,points]=await page.evaluate(f=>window.drawFrame(f),f);
    const data=Buffer.from(base64,"base64");
    if(data.length<10000)throw Error("Empty frame "+f);
    const row=rows[f-cuts[part]];
    for(const [k,p] of Object.entries(points)){
      const q=row.p[k];
      const error=Math.hypot(p[0]-q[0],p[1]+10-q[1],p[2]-q[2]);
      if(!(error<.0001))throw Error("Pose mismatch "+f+" "+k+" "+error);
      peak=Math.max(peak,error);
    }
    if(preview.length)writeFileSync(output+"preview"+f+".jpg",data);
    else if(!encoder.stdin.write(data))await once(encoder.stdin,"drain");
    if(f%150===0||preview.length)console.log(f,Math.round(performance.now()-start),"ms",data.length);
  }
  if(encoder){
    const exit=once(encoder,"exit");encoder.stdin.end();
    if((await exit)[0]!==0)throw Error("Encoding failed");
    writeFileSync(output+"capture"+part+".json",JSON.stringify({gpu,scale,bake,frames:frames.length,first:frames[0],last:frames.at(-1),peak}));
  }
  console.log("Peak render discrepancy",peak);
}finally{
  if(encoder?.exitCode===null)encoder.kill();
  await browser?.close();
  server.httpServer?.closeAllConnections();
  await server.close();
}
