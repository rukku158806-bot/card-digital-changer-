"""Draws the 2D game's vehicles, towers and buildings from 3D models, so everything has the same angle, light and outline.
Run it after changing vehicles.js:  pip install playwright pillow && playwright install chromium && python render.py
It writes ../../art/veh_*.webp and the VEH_INFO part of ../../art/art.js."""
import base64,io,json,math,pathlib
from PIL import Image,ImageFilter,ImageEnhance,ImageChops
from playwright.sync_api import sync_playwright
HERE=pathlib.Path(__file__).resolve().parent;ART=HERE.parent.parent/'art'
PX=1.6;S=300;OUT=2
JS="""async()=>{const T=THREE;T.ColorManagement.legacyMode=false;const N=%d,r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});r.setSize(N,N);r.setClearColor(0,0);r.outputEncoding=T.sRGBEncoding;r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;
const s=new T.Scene();s.add(new T.HemisphereLight(0xffffff,0x8a8068,.95));const L=new T.DirectionalLight(0xfff0d0,1.75);L.position.set(-800,1150,900);L.castShadow=true;L.shadow.mapSize.set(2048,2048);const q=L.shadow.camera;q.left=q.bottom=-190;q.right=q.top=190;q.near=200;q.far=3000;L.shadow.bias=-.001;L.shadow.normalBias=1;s.add(L);
const v=%f,t=55*Math.PI/180,c=new T.OrthographicCamera(-v/2,v/2,v/2,-v/2,1,8000);c.position.set(0,3000*Math.cos(t),3000*Math.sin(t));c.lookAt(0,0,0);
window.G3={};for(const k in MD){const b=atob(MD[k].split(',')[1]),u=new Uint8Array(b.length);for(let j=0;j<b.length;j++)u[j]=b.charCodeAt(j);const g=await new Promise((a,e)=>new T.GLTFLoader().parse(u.buffer,'',a,e));const o=g.scene,B=new T.Box3().setFromObject(o),z=B.getSize(new T.Vector3()),m=B.getCenter(new T.Vector3());o.position.sub(new T.Vector3(m.x,B.min.y,m.z));const h=new T.Group();h.add(o);h.w=Math.max(z.x,z.z);o.traverse(e=>{if(e.isMesh)e.castShadow=e.receiveShadow=true});G3[k]=h}
window.shot=(k,ang,o)=>{if(G3[k]){const h=G3[k];h.scale.setScalar(o.w/h.w);h.rotation.y=o.ry||0;s.add(h);r.render(s,c);s.remove(h);return r.domElement.toDataURL()}
 const m=VEH.make(k),P=m.parts;s.add(m.root);m.root.rotation.y=-ang;m.root.position.y=-(o.dy||0);for(const n in P)P[n].visible=!o.only||o.only.includes(n);
 if(o.pivot){const h=P[o.pivot].userData.home;P[o.pivot].position.set(0,h[1],0)}
 if(o.walk!=null&&P.legL){P.legL.rotation.z=Math.sin(o.walk)*.42;P.legR.rotation.z=-Math.sin(o.walk)*.42;P.legL.position.y+=Math.max(0,Math.cos(o.walk))*5;P.legR.position.y+=Math.max(0,-Math.cos(o.walk))*5}
 if(P.fl){const w=o.trot||0;P.fl.rotation.z=P.br.rotation.z=Math.sin(w)*.6;P.fr.rotation.z=P.bl.rotation.z=-Math.sin(w)*.6}
 if(o.spin!=null)for(const n of ['r1','r2','r3','r4','rotor'])if(P[n])P[n].rotation.y=o.spin;
 r.render(s,c);s.remove(m.root);return r.domElement.toDataURL('image/png')}}"""%(int(S*PX),S)
D16=[i*2*math.pi/16 for i in range(16)];D8=D16[::2];jobs={}
for k in ('jeep','apc','tank','art'):
    jobs[k+'_body']=[(k,a,{'only':['body']}) for a in D16];jobs[k+'_gun']=[(k,a,{'only':['gun'],'pivot':'gun'}) for a in D16]
jobs['mech_legs']=[('mech',a,{'only':['legL','legR'],'walk':w}) for a in D8 for w in (0,1.571,3.142,4.712)]
jobs['mech_gun']=[('mech',a,{'only':['gun'],'pivot':'gun'}) for a in D16]
jobs['drone_body']=[('drone',a,{'spin':w}) for a in D8 for w in (0,.785)]
jobs['heli_body']=[('heli',a,{'only':['body','tail']}) for a in D16]
jobs['heli_rotor']=[('heli',0,{'only':['rotor'],'pivot':'rotor','spin':i*math.pi/2/5}) for i in range(5)]
jobs['jet_body']=[('jet',a,{}) for a in D16]
for k in ('mgun','gat','cannon','rocket','beam'):jobs[k+'_gun']=[(k,a,{}) for a in D16]
jobs['slight_gun']=[('slight',a,{'only':['gun']}) for a in D16]
for k,o in (('crate',{}),('chute',{}),('radar',{}),('twbase',{}),('coil',{}),('slight',{'only':['body']})):jobs[k+'_body']=[(k,.45 if k in('crate','chute','radar') else 0,o)]
Q=math.pi/2
for k in('kennel','bench','spost'):jobs[k+'_body']=[(k,Q,{})]
for k in('snest','wtower'):jobs[k+'_body']=[(k,Q,{'only':['body'],'dy':70})];jobs[k+'_front']=[(k,Q,{'only':['front'],'dy':70})]
for k in('mortar','pillbox'):jobs[k+'_body']=[(k,Q,{'only':['body']})];jobs[k+'_gun']=[(k,a,{'only':['gun']}) for a in D16]
jobs['dog_body']=[('dog',a,{'trot':w}) for a in D8 for w in(0,1.571,3.142,4.712)]
jobs['hq_body']=[('hq',0,{'w':178})];jobs['barracks_body']=[('barracks',0,{'w':138,'ry':1.571})]
CAMP=('kennel','bench','spost','snest','wtower','mortar','pillbox','dog')
STONE=('twbase_body','hq_body','barracks_body','slight_body','pillbox_body')
def grade(im,name):
    camp=name.split('_')[0] in CAMP;a=im.getchannel('A');rgb=im.convert('RGB')
    rgb=ImageEnhance.Color(rgb).enhance(1.04 if camp else 1.22);rgb=ImageEnhance.Contrast(rgb).enhance(1.08);rgb=ImageEnhance.Brightness(rgb).enhance(.93 if name in STONE else .97 if camp else 1.03)
    # dark outline like the soldiers have
    big=a.filter(ImageFilter.MaxFilter(OUT*2+1)).filter(ImageFilter.GaussianBlur(.6));o=Image.new('RGBA',im.size,(24,22,16,0));o.putalpha(big);rgb.putalpha(a);return Image.alpha_composite(o,rgb)
info={};data={};tot=0
if __name__=='__main__':
  with sync_playwright() as p:
    b=p.chromium.launch(args=["--use-gl=swiftshader","--ignore-gpu-blocklist","--enable-unsafe-swiftshader"]);q=b.new_page();q.on('pageerror',lambda e:print('ERR',str(e)[:400]));q.goto('about:blank');q.set_content('<html></html>');q.add_script_tag(path=str(HERE/'three-bundle.min.js'));q.add_script_tag(path=str(HERE/'vehicles.js'))
    q.add_script_tag(content='window.MD='+json.dumps({k:'data:model/gltf-binary;base64,'+base64.b64encode((HERE/(k+'.glb')).read_bytes()).decode() for k in('hq','barracks')}));q.evaluate(JS)
    for name,fr in jobs.items():
        ims=[grade(Image.open(io.BytesIO(base64.b64decode(q.evaluate("([k,a,o])=>shot(k,a,o)",list(f)).split(',')[1]))).convert('RGBA'),name) for f in fr]
        bb=[i.getbbox() for i in ims];x0=min(b[0] for b in bb);y0=min(b[1] for b in bb);x1=max(b[2] for b in bb);y1=max(b[3] for b in bb);cw,ch=x1-x0,y1-y0;cols=min(8,len(ims));o=Image.new('RGBA',(cw*cols,ch*math.ceil(len(ims)/cols)))
        for i,im in enumerate(ims):o.paste(im.crop((x0,y0,x1,y1)),(cw*(i%cols),ch*(i//cols)))
        f=io.BytesIO();o.save(f,'WEBP',quality=84,alpha_quality=92,method=6);f=f.getvalue();tot+=len(f);c=S*PX/2;cy=c+fr[0][2].get('dy',0)*math.cos(math.radians(35))*PX
        info[name]={'w':cw,'h':ch,'ax':c-x0,'ay':cy-y0,'c':cols,'n':len(ims)};open(ART/('veh_'+name+'.webp'),'wb').write(f)
  s=(ART/'art.js').read_text(encoding='utf8');i=s.index('window.VEH_INFO = ');s=s[:i]+'window.VEH_INFO = '+json.dumps({'px':PX,'s':info},separators=(',',':'))+';\n'
  (ART/'art.js').write_text(s,encoding='utf8');print(len(info),'sheets,',tot//1024,'KB')
