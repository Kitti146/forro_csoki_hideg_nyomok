import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {getAuth, signInAnonymously} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {getDatabase, ref, set, get, onValue, runTransaction} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js';

const app = initializeApp({
 apiKey:"AIzaSyA-Qa1xiJ2sCXOu8UNnzoWj_mJ5uIcSwZU",
 authDomain:"hot-chocolate-cold-clues.firebaseapp.com",
 databaseURL:"https://hot-chocolate-cold-clues-default-rtdb.europe-west1.firebasedatabase.app",
 projectId:"hot-chocolate-cold-clues",
 appId:"1:206208034085:web:0fa340f526069845bea6cc"
});
const auth = getAuth(app);
const db = getDatabase(app);
let clockOffset=0;

function showError(error){
 const message=document.getElementById('online-error');
 if(message)message.textContent='A Firebase-művelet nem sikerült. '+(error.code||error.message);
}

async function connect(){
 await auth.authStateReady();
 const uid=auth.currentUser?.uid||(await signInAnonymously(auth)).user.uid;
 onValue(ref(db,'.info/serverTimeOffset'), snapshot=>{clockOffset=snapshot.val()||0;});
 return uid;
}
let identity;
function currentUid(){return identity ||= connect().catch(error=>{identity=null;throw error;});}
const now=()=>Date.now()+clockOffset;

async function enter(code,role,name){
 const uid=await currentUid();
 const room=ref(db,'rooms/'+code);
 if(role==='host'){
  await set(room,{meta:{owner:uid,phase:'lobby',question:'0',deadline:0}});
 }
 let meta=null,roster={},answers={},busy=false,observed=false;
 const controller={
  role,code,now,
  async transition(phase, question){
   if(role!=='host'||busy)return;
   busy=true;
   try{
    await runTransaction(room,current=>{
     if(!current)return;
     const state=current.meta;
     if(phase==='ready'&&(state.phase!=='lobby'||!Object.keys(current.roster||{}).length))return;
     if(phase==='open'&&!(state.phase==='ready'&&state.question===String(question)||state.phase==='reveal'&&Number(state.question)+1===question))return;
     if(phase==='end'&&state.phase!=='ready'&&state.phase!=='reveal'&&state.phase!=='champion')return;
     if(phase==='champion'&&state.phase!=='end')return;
     state.phase=phase;
     state.question=String(question);
     if(phase==='open')state.deadline=now()+60000;
     return current;
    },{applyLocally:false});
   }catch(error){showError(error);}finally{busy=false;}
  },
  async answer(question,position){
   if(role!=='team'||busy)return;
   busy=true;
   try{await set(ref(db,'rooms/'+code+'/answers/'+uid+'/'+question),position);}
   catch(error){showError(error);}finally{busy=false;}
  },
  async settle(){
   if(role!=='host'||busy||meta?.phase!=='open')return;
   const question=meta.question;
   const index=Number(question);
   if(now()<meta.deadline&&!Object.keys(roster).every(id=>Number.isInteger(answers[id]?.[question])))return;
   const correct=window.quizOnline.correctPosition(index);
   busy=true;
   try{
    await runTransaction(room,current=>{
     if(current?.meta.phase!=='open'||current.meta.question!==question)return;
     const ids=Object.keys(current.roster||{});
     const picks=current.answers||{};
     if(now()<current.meta.deadline&&!ids.every(id=>Number.isInteger(picks[id]?.[question])))return;
     const scores=current.meta.scores||{};
     for(const id of ids){
      if(picks[id]?.[question]!==correct)continue;
      scores[id]??=[0,0,0,0];
      scores[id][Math.floor(index/5)]++;
     }
     current.meta.scores=scores;
     current.meta.correct=correct;
     current.meta.phase='reveal';
     return current;
    },{applyLocally:false});
   }catch(error){showError(error);}finally{busy=false;}
  }
 };
 function refresh(){
  if(!meta)return;
  observed=true;
  const question=Number(meta.question);
  const choices=window.quizOnline.optionsFor(question);
  const teams=Object.entries(roster).map(([id,name])=>{
   const answer=role==='host'?answers[id]?.[meta.question]:id===uid?answers[meta.question]:undefined;
   return {id,name,prizes:meta.scores?.[id]||[0,0,0,0],answer:Number.isInteger(answer)?choices[answer]:null};
  });
  const submitted=role==='host'?teams.filter(team=>team.answer!==null).length:undefined;
  window.quizOnline.update(controller,{phase:meta.phase,index:question,deadline:meta.deadline,teams,active:role==='team'?teams.findIndex(team=>team.id===uid):-1,submitted});
 }
 if(role==='host'){
  onValue(room,snapshot=>{
   const state=snapshot.val();
   if(!state)return;
   ({meta,roster={},answers={}}=state);refresh();
  },showError);
 }else{
  const path='rooms/'+code;
  onValue(ref(db,path+'/roster'), snapshot=>{roster=snapshot.val()||{};refresh();},showError);
  if(role==='team')onValue(ref(db,path+'/answers/'+uid),snapshot=>{answers=snapshot.val()||{};refresh();},showError);
  onValue(ref(db,path+'/meta'),snapshot=>{
   meta=snapshot.val();
   if(!meta&&!observed){showError(new Error('Ilyen szoba nincs.'));return;}
   refresh();
  },showError);
  if(role==='team'){
   const registration=ref(db,path+'/roster/'+uid);
   // The existing registration survives refreshing or reopening the tab.
   if(!(await get(registration)).exists())await set(registration,name);
  }
 }
}

let connecting=false;
window.connectQuiz=async (code,role,name)=>{
 if(connecting)return;
 connecting=true;
 try{
  if(role==='host'){
   code=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n%32]).join('');
  }else if(!/^[A-HJ-NP-Z2-9]{8}$/.test(code)){
   throw new Error('Érvénytelen szobakód.');
  }
  await enter(code,role,name);
 }catch(error){showError(error);}finally{connecting=false;}
};
