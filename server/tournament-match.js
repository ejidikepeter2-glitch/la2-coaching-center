import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp, FieldPath } from "firebase-admin/firestore";
import { assertAccountAllowed } from "../api/_account-access.js";
import { randomUUID } from "node:crypto";

const OWNER_EMAIL = "peterejidike53@gmail.com";
const clean = (v, max = 160) => String(v ?? "").trim().slice(0, max);
function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)), storageBucket: "jamb-cbt-mock.firebasestorage.app" });
}
function fail(status, message) { const e = new Error(message); e.statusCode = status; throw e; }
function safeId(value) { const s = clean(value, 128); return /^[A-Za-z0-9_-]{1,128}$/.test(s) ? s : ""; }
function safeQuestionImage(q) { const raw=String(q?.diagramUrl||q?.imageUrl||q?.questionImageUrl||q?.imageURL||"").trim(); return /^https:\/\/(firebasestorage\.googleapis\.com|res\.cloudinary\.com)\//i.test(raw) ? raw.slice(0,2000) : ""; }
function shuffled(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
function publicQuestions(match) {
  return (match.questions || []).map(q => ({
    questionId: q.questionId, questionText: q.questionText, options: q.options,
    diagramUrl: q.diagramUrl || "", subject: q.subject || "", topic: q.topic || ""
  }));
}
async function notify(db, uid, title, body, extra = {}) {
  await db.collection("tournamentNotifications").doc(uid).collection("items").add({
    title: clean(title, 100), body: clean(body, 500), ...extra,
    read: false, createdAt: FieldValue.serverTimestamp()
  });
}
async function getProfileName(db, uid) {
  const snap = await db.collection("publicProfiles").doc(uid).get();
  return clean(snap.data()?.displayName || snap.data()?.username || "LA2 Student", 80);
}
async function finalizeIfExpired(db, matchRef, match) {
  if (match.status !== "live" || !match.endsAt || match.endsAt.toDate().getTime() > Date.now()) return match;
  const attemptsSnap = await matchRef.collection("attempts").get();
  const attempts = {};
  attemptsSnap.docs.forEach(d => attempts[d.id] = d.data());
  const participantUids = match.participantUids || [];
  for (const uid of participantUids) {
    if (!attempts[uid]) {
      const zero = { uid, answers: (match.questions || []).map(() => -1), score: 0, total: (match.questions || []).length, submittedAt: FieldValue.serverTimestamp(), autoSubmitted: true };
      await matchRef.collection("attempts").doc(uid).create(zero).catch(() => {});
      attempts[uid] = zero;
    }
  }
  const scoreFor = teamId => {
    const team = teamId === match.teamAId ? match.teamA : match.teamB;
    const scores = (team.memberUids || []).map(uid => Number(attempts[uid]?.score || 0));
    return { average: scores.length ? scores.reduce((a,b)=>a+b,0)/4 : 0, individualScores: scores };
  };
  const a = scoreFor(match.teamAId), b = scoreFor(match.teamBId);
  const winnerTeamId = a.average === b.average ? null : a.average > b.average ? match.teamAId : match.teamBId;
  await matchRef.update({
    status: "completed", completedAt: FieldValue.serverTimestamp(),
    teamAScore: a.average, teamBScore: b.average, teamAIndividualScores: a.individualScores,
    teamBIndividualScores: b.individualScores, winnerTeamId, isDraw: !winnerTeamId
  });
  return { ...match, status:"completed", teamAScore:a.average, teamBScore:b.average, winnerTeamId, isDraw:!winnerTeamId };
}
async function buildStandings(db, tournamentId) {
  const snap=await db.collection("tournamentMatches").where("tournamentId","==",tournamentId).get();
  const groups=new Map(), h2h=new Map();
  const ensure=(groupName,teamId,team)=>{
    if(!groups.has(groupName))groups.set(groupName,new Map());
    const group=groups.get(groupName);
    if(!group.has(teamId))group.set(teamId,{teamId,teamName:team.teamName,groupName,played:0,wins:0,draws:0,losses:0,points:0,for:0,against:0,scoreDifference:0});
    return group.get(teamId);
  };
  for(const doc of snap.docs.filter(d=>d.data().stage==="group")){
    const m=doc.data(), a=ensure(m.groupName,m.teamAId,m.teamA), b=ensure(m.groupName,m.teamBId,m.teamB);
    if(m.status==="completed"){
      const as=Number(m.teamAScore||0),bs=Number(m.teamBScore||0);
      a.played++;b.played++;a.for+=as;a.against+=bs;b.for+=bs;b.against+=as;
      if(as>bs){a.wins++;a.points+=3;b.losses++;}
      else if(bs>as){b.wins++;b.points+=3;a.losses++;}
      else{a.draws++;b.draws++;a.points++;b.points++;}
      h2h.set(m.teamAId+"_"+m.teamBId,as>bs?3:as===bs?1:0);
      h2h.set(m.teamBId+"_"+m.teamAId,bs>as?3:as===bs?1:0);
    } else if(m.status==="disqualified"){
      const disq=m.disqualifiedTeamId||null;
      if(disq===m.teamAId){a.played++;a.losses++;b.played++;b.wins++;b.points+=3;}
      else if(disq===m.teamBId){b.played++;b.losses++;a.played++;a.wins++;a.points+=3;}
    }
  }
  const result={};
  for(const [groupName,teams] of groups){
    const list=[...teams.values()];
    list.forEach(t=>t.scoreDifference=t.for-t.against);
    list.sort((a,b)=>{
      if(b.points!==a.points)return b.points-a.points;
      const ah=h2h.get(a.teamId+"_"+b.teamId)||0,bh=h2h.get(b.teamId+"_"+a.teamId)||0;
      if(ah!==bh)return bh-ah;
      if(b.scoreDifference!==a.scoreDifference)return b.scoreDifference-a.scoreDifference;
      if(b.for!==a.for)return b.for-a.for;
      return a.teamName.localeCompare(b.teamName);
    });
    result[groupName]=list;
  }
  return result;
}
function nextStage(stage) {
  return ({round_of_16:"quarter_final",quarter_final:"semi_final",semi_final:"grand_final",grand_final:"completed"})[stage]||null;
}
async function getMatchQuestionSet(db, tournament, match) {
  const requested = Math.max(5, Math.min(60, Number(match.questionCount || tournament.questionCount) || 20));
  const subjects = Array.isArray(tournament.subjects) ? tournament.subjects.map(x=>clean(x,50)).filter(Boolean) : [];
  const snapshot = await db.collection("tournamentQuestionBank").where("approved", "==", true).limit(600).get();
  const candidates = snapshot.docs.filter(d => {
    const q = d.data();
    const options = Array.isArray(q.options) ? q.options : ["A","B","C","D","E"].filter(k=>q.options?.[k]).map(k=>q.options[k]);
    return q.questionText && options.length >= 4 &&
      (!subjects.length || subjects.some(s => s.toLowerCase() === clean(q.subject,50).toLowerCase()));
  });
  const eligible = [];
  const randomized = shuffled(candidates);
  for (let offset=0;offset<randomized.length && eligible.length<requested;offset+=100) {
    const chunk=randomized.slice(offset,offset+100);
    const answerSnaps=await db.getAll(...chunk.map(doc=>db.collection("tournamentQuestionKeys").doc(doc.id)));
    for(let i=0;i<chunk.length && eligible.length<requested;i++){
      const doc=chunk[i],answerSnap=answerSnaps[i];
      if(!answerSnap.exists)continue;
      const answer=answerSnap.data()||{},q=doc.data();
      const options=Array.isArray(q.options)?q.options.map(String):["A","B","C","D","E"].filter(k=>q.options?.[k]).map(k=>String(q.options[k]));
      const answerIndex=Number.isInteger(answer.answerIndex)?answer.answerIndex:
        ["A","B","C","D","E"].filter(k=>q.options?.[k]).indexOf(clean(answer.correctOption,2).toUpperCase());
      if(answerIndex<0||answerIndex>=options.length)continue;
      const diagram=safeQuestionImage(q);
      eligible.push({
        public:{questionId:doc.id,questionText:String(q.questionText),options,
          diagramUrl:diagram,
          subject:clean(q.subject,50),topic:clean(q.topic,100)},
        answer:{answerIndex,explanation:clean(answer.explanation,2000)}
      });
    }
  }
  return eligible;
}
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const token = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Please sign in." });
    const app = getAdmin(), auth = getAuth(app), db = getFirestore(app);
    const actor = await auth.verifyIdToken(token);
    await assertAccountAllowed(db, actor.uid);
    const userSnap = await db.collection("users").doc(actor.uid).get();
    const role = clean(userSnap.data()?.role || "student").toLowerCase();
    const isOwner = clean(actor.email).toLowerCase() === OWNER_EMAIL;
    const isAdmin = isOwner || role === "admin";
    const body = req.body || {}, action = clean(body.action, 40);
    const tournamentId = safeId(body.tournamentId), matchId = safeId(body.matchId);
    const tournamentRef = tournamentId ? db.collection("tournaments").doc(tournamentId) : null;
    const matchRef = matchId ? db.collection("tournamentMatches").doc(matchId) : null;

    if (action === "generate-group-fixtures") {
      if (!isAdmin) fail(403, "Only the Super Admin or an Admin can generate official fixtures.");
      if (!tournamentRef) fail(400, "Choose a tournament.");
      const tSnap = await tournamentRef.get();
      if (!tSnap.exists) fail(404, "Tournament not found.");
      const t = tSnap.data();
      if (t.fixturesGenerated) fail(409, "Group fixtures have already been generated.");
      const teamSnap = await db.collection("tournamentTeams").where("tournamentId","==",tournamentId).get();
      const teams = shuffled(teamSnap.docs.filter(d=>d.data().status==="approved").map(d=>({id:d.id,...d.data()})));
      if (teams.length !== Number(t.teamLimit)) fail(409, "Exactly "+t.teamLimit+" approved teams are required. Currently approved: "+teams.length+".");
      if (teams.some(team => team.memberCount !== 4 || (team.memberUids||[]).length !== 4)) fail(409, "Every approved team must have four accepted players.");
      if (Number(t.teamLimit) === 4) {
        const batch = db.batch(), created = [];
        const pairs = [[teams[0], teams[1]], [teams[2], teams[3]]];
        pairs.forEach(([a,b], index) => {
          const ref = db.collection("tournamentMatches").doc(randomUUID().replace(/-/g,""));
          batch.set(ref, {
            tournamentId, tournamentTitle:t.title, stage:"semi_final", roundNumber:1,
            matchNumber:index+1, teamAId:a.id, teamBId:b.id,
            teamA:{teamName:a.teamName,memberUids:a.memberUids,memberNames:a.memberNames},
            teamB:{teamName:b.teamName,memberUids:b.memberUids,memberNames:b.memberNames},
            participantUids:[...a.memberUids,...b.memberUids],
            status:"unscheduled", schedulingMode:"separate", createdAt:FieldValue.serverTimestamp()
          });
          created.push(ref.id);
        });
        batch.update(tournamentRef,{fixturesGenerated:true,groupCount:0,stage:"semi_final",status:"knockout",format:"4-team-knockout",updatedAt:FieldValue.serverTimestamp()});
        await batch.commit();
        return res.status(201).json({success:true,groupCount:0,matchCount:created.length,matchIds:created,stage:"semi_final",message:"Four-team knockout fixtures created: two semi-finals. Winners advance directly to the grand final."});
      }
      const groupCount = teams.length / 4;
      const groups = [];
      for (let g=0;g<groupCount;g++) groups.push(teams.slice(g*4,g*4+4));
      const roundPairs = [[[0,1],[2,3]],[[0,2],[1,3]],[[0,3],[1,2]]];
      const batch = db.batch(), created = [];
      groups.forEach((group,g)=>{
        const groupName = "Group "+String.fromCharCode(65+g);
        group.forEach(team=>batch.update(db.collection("tournamentTeams").doc(team.id),{groupName,groupIndex:g}));
        roundPairs.forEach((pairs,roundIndex)=>pairs.forEach(([a,b],pairIndex)=>{
          const ref = db.collection("tournamentMatches").doc(randomUUID().replace(/-/g,""));
          const match = {
            tournamentId, tournamentTitle:t.title, stage:"group", groupName,
            roundNumber:roundIndex+1, matchNumber:pairIndex+1,
            teamAId:group[a].id, teamBId:group[b].id,
            teamA:{teamName:group[a].teamName,memberUids:group[a].memberUids,memberNames:group[a].memberNames},
            teamB:{teamName:group[b].teamName,memberUids:group[b].memberUids,memberNames:group[b].memberNames},
            participantUids:[...group[a].memberUids,...group[b].memberUids],
            status:"unscheduled", schedulingMode:"separate", createdAt:FieldValue.serverTimestamp()
          };
          batch.set(ref,match); created.push(ref.id);
        }));
      });
      batch.update(tournamentRef,{fixturesGenerated:true,groupCount,stage:"group",status:"fixtures_ready",updatedAt:FieldValue.serverTimestamp()});
      await batch.commit();
      return res.status(201).json({success:true,groupCount,matchCount:created.length,matchIds:created});
    }

    if (action === "list-matches") {
      if (!tournamentRef) fail(400,"Choose a tournament.");
      const snap = await db.collection("tournamentMatches").where("tournamentId","==",tournamentId).limit(500).get();
      const matches = snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.stage||"").localeCompare(b.stage||"")||(a.groupName||"").localeCompare(b.groupName||"")||Number(a.roundNumber||0)-Number(b.roundNumber||0));
      return res.status(200).json({matches:matches.map(m=>({id:m.id,stage:m.stage,groupName:m.groupName||"",roundNumber:m.roundNumber||0,teamAId:m.teamAId,teamBId:m.teamBId,teamAName:m.teamA?.teamName||"",teamBName:m.teamB?.teamName||"",isPlayer:(m.participantUids||[]).includes(actor.uid),status:m.status,scheduledAt:m.scheduledAt?.toDate?.().toISOString?.()||null,teamAScore:m.status==="completed"?m.teamAScore:null,teamBScore:m.status==="completed"?m.teamBScore:null,winnerTeamId:m.status==="completed"?m.winnerTeamId:null}))});
    }

    if (action === "question-candidates") {
      if (!isAdmin) fail(403,"Only the Super Admin or an Admin can review tournament questions.");
      const subject=clean(body.subject,50);
      const page=Math.max(1,Math.min(100000,Math.floor(Number(body.page)||1)));
      const pageSize=Math.max(10,Math.min(50,Math.floor(Number(body.pageSize)||25)));
      let base=db.collection("pastQuestions").where("published","==",true);
      if(subject)base=base.where("subject","==",subject);
      const countSnap=await base.count().get();
      const total=Number(countSnap.data().count||0);
      const totalPages=Math.max(1,Math.ceil(total/pageSize));
      const safePage=Math.min(page,totalPages);
      const source=await base.orderBy(FieldPath.documentId()).offset((safePage-1)*pageSize).limit(pageSize).get();
      const rows=[];
      const refs=source.docs.flatMap(doc=>[
        db.collection("pastQuestionAnswers").doc(doc.id),
        db.collection("tournamentQuestionBank").doc(doc.id)
      ]);
      if(refs.length){
        const snapshots=await db.getAll(...refs);
        for(let i=0;i<source.docs.length;i++){
          const doc=source.docs[i],q=doc.data(),key=snapshots[i*2],approved=snapshots[i*2+1];
          rows.push({id:doc.id,subject:clean(q.subject,50),exam:clean(q.exam,20),year:clean(q.year,20),
            questionText:clean(q.questionText,500),diagramUrl:safeQuestionImage(q),hasAnswerKey:key.exists,approved:approved.exists&&approved.data()?.approved===true});
        }
      }
      return res.status(200).json({questions:rows,page:safePage,pageSize,total,totalPages,hasPrevious:safePage>1,hasNext:safePage<totalPages});
    }

    if (action === "approve-questions") {
      if (!isAdmin) fail(403,"Only the Super Admin or an Admin can approve tournament questions.");
      const ids=Array.isArray(body.questionIds)?[...new Set(body.questionIds.map(safeId).filter(Boolean))].slice(0,100):[];
      if(!ids.length)fail(400,"Select at least one question to approve.");
      const batch=db.batch();let approvedCount=0,skippedCount=0;
      for(const id of ids){
        const [questionSnap,keySnap]=await Promise.all([
          db.collection("pastQuestions").doc(id).get(),
          db.collection("pastQuestionAnswers").doc(id).get()
        ]);
        if(!questionSnap.exists||!keySnap.exists){skippedCount++;continue;}
        const q=questionSnap.data(),key=keySnap.data()||{};
        const optionKeys=["A","B","C","D","E"].filter(k=>q.options?.[k]);
        const answerIndex=optionKeys.indexOf(clean(key.correctOption,2).toUpperCase());
        if(q.published!==true||!q.questionText||answerIndex<0){skippedCount++;continue;}
        const diagram=String(q.diagramUrl||"");
        batch.set(db.collection("tournamentQuestionBank").doc(id),{
          sourceQuestionId:id,exam:clean(q.exam,20),subject:clean(q.subject,50),year:clean(q.year,20),
          topic:clean(q.topic,100),questionText:String(q.questionText),options:optionKeys.map(k=>String(q.options[k])),
          diagramUrl:(diagram.startsWith("https://firebasestorage.googleapis.com/")||diagram.startsWith("https://res.cloudinary.com/"))?diagram.slice(0,2000):"",
          approved:true,approvedBy:actor.uid,approvedAt:FieldValue.serverTimestamp()
        });
        batch.set(db.collection("tournamentQuestionKeys").doc(id),{
          answerIndex,explanation:clean(key.explanation,2000),approvedBy:actor.uid,approvedAt:FieldValue.serverTimestamp()
        });
        approvedCount++;
      }
      if(approvedCount)await batch.commit();
      return res.status(200).json({success:true,approvedCount,skippedCount,message:approvedCount+" questions approved for LA2 tournaments. "+skippedCount+" skipped because an approved answer key was missing or invalid."});
    }

    if (action === "get-standings") {
      if (!tournamentRef) fail(400,"Choose a tournament.");
      const standings=await buildStandings(db,tournamentId);
      return res.status(200).json({groups:standings});
    }

    if (action === "create-tiebreaker") {
      if (!isAdmin) fail(403,"Only the Super Admin or an Admin can arrange a tiebreaker.");
      if (!matchRef) fail(400,"Choose the tied match.");
      const snap=await matchRef.get();
      if(!snap.exists||snap.data().status!=="completed"||snap.data().isDraw!==true) fail(409,"A tiebreaker can only be created for a completed tied match.");
      const source=snap.data();
      const old=await db.collection("tournamentMatches").where("parentMatchId","==",matchId).limit(1).get();
      if(!old.empty) fail(409,"A tiebreaker has already been created for this match.");
      const ref=db.collection("tournamentMatches").doc(randomUUID().replace(/-/g,""));
      await ref.set({
        tournamentId:source.tournamentId,tournamentTitle:source.tournamentTitle,stage:"sudden_death",
        parentMatchId:matchId,teamAId:source.teamAId,teamBId:source.teamBId,
        teamA:source.teamA,teamB:source.teamB,participantUids:source.participantUids,
        status:"unscheduled",questionCount:5,durationMinutes:5,schedulingMode:"separate",
        createdAt:FieldValue.serverTimestamp()
      });
      return res.status(201).json({success:true,matchId:ref.id,message:"Five-question sudden-death tiebreaker created. Schedule it separately."});
    }

    if (action === "advance-round") {
      if (!isAdmin) fail(403,"Only the Super Admin or an Admin can advance tournament rounds.");
      if (!tournamentRef) fail(400,"Choose a tournament.");
      const tSnap=await tournamentRef.get();
      if(!tSnap.exists) fail(404,"Tournament not found.");
      const tournament=tSnap.data(), currentStage=clean(body.stage||tournament.stage||"group",30);
      if(tournament.stage&&tournament.stage!==currentStage)fail(409,"The tournament has already moved to "+String(tournament.stage).replaceAll("_"," ")+". Refresh the match centre.");
      const allSnap=await db.collection("tournamentMatches").where("tournamentId","==",tournamentId).get();
      const all=allSnap.docs.map(d=>({id:d.id,...d.data()}));
      if(currentStage==="group"){
        const teamsSnap=await db.collection("tournamentTeams").where("tournamentId","==",tournamentId).get();
        const disqualified=new Set(teamsSnap.docs.filter(d=>d.data().status==="disqualified").map(d=>d.id));
        const batch=db.batch();
        let changed=false;
        for(const m of all.filter(x=>x.stage==="group"&&!["completed","disqualified"].includes(x.status))){
          const dq=disqualified.has(m.teamAId)?m.teamAId:disqualified.has(m.teamBId)?m.teamBId:null;
          if(dq){batch.update(db.collection("tournamentMatches").doc(m.id),{status:"disqualified",disqualifiedTeamId:dq,winnerTeamId:dq===m.teamAId?m.teamBId:m.teamAId,disqualificationReason:"Team disqualified earlier in the tournament.",completedAt:FieldValue.serverTimestamp()});changed=true;}
        }
        if(changed)await batch.commit();
        const refreshed=await db.collection("tournamentMatches").where("tournamentId","==",tournamentId).get();
        if(refreshed.docs.filter(d=>d.data().stage==="group").some(d=>!["completed","disqualified"].includes(d.data().status))) fail(409,"The group stage is not finished. Every group match must be completed or forfeited first.");
        const standings=await buildStandings(db,tournamentId);
        const groupNames=Object.keys(standings).sort();
        if(!groupNames.length||groupNames.some(name=>standings[name].length<2))fail(409,"Group standings are incomplete.");
        const qualifiers=groupNames.map(name=>{const eligible=standings[name].filter(team=>!disqualified.has(team.teamId));return {group:name,first:eligible[0],second:eligible[1]};});
        if(qualifiers.some(q=>!q.first||!q.second))fail(409,"A group has fewer than two eligible teams after disqualifications. Super Admin review is required.");
        const qualifiedCount=qualifiers.length*2;
        const stage=qualifiedCount===16?"round_of_16":qualifiedCount===8?"quarter_final":qualifiedCount===4?"semi_final":null;
        if(!stage)fail(409,"The tournament needs 4, 8 or 16 group qualifiers to form the knockout bracket.");
        const pairs=[];
        for(let i=0;i<qualifiers.length;i+=2){
          const a=qualifiers[i],b=qualifiers[i+1];
          if(!b)fail(409,"An even number of groups is required for knockout progression.");
          pairs.push([a.first,b.second],[b.first,a.second]);
        }
        const createBatch=db.batch();
        for(const [a,b] of pairs){
          const teamA=(await db.collection("tournamentTeams").doc(a.teamId).get()).data();
          const teamB=(await db.collection("tournamentTeams").doc(b.teamId).get()).data();
          const ref=db.collection("tournamentMatches").doc(randomUUID().replace(/-/g,""));
          createBatch.set(ref,{tournamentId,tournamentTitle:tournament.title,stage,roundNumber:1,teamAId:a.teamId,teamBId:b.teamId,
            teamA:{teamName:a.teamName,memberUids:teamA.memberUids,memberNames:teamA.memberNames},
            teamB:{teamName:b.teamName,memberUids:teamB.memberUids,memberNames:teamB.memberNames},
            participantUids:[...teamA.memberUids,...teamB.memberUids],status:"unscheduled",schedulingMode:"separate",createdAt:FieldValue.serverTimestamp()});
        }
        createBatch.update(tournamentRef,{stage,status:"knockout",qualifiedTeamIds:qualifiers.flatMap(q=>[q.first.teamId,q.second.teamId]),updatedAt:FieldValue.serverTimestamp()});
        await createBatch.commit();
        return res.status(201).json({success:true,stage,matchCount:pairs.length,qualifiers:qualifiers.map(q=>({group:q.group,first:q.first.teamName,second:q.second.teamName})),message:"Group stage complete. "+stage.replaceAll("_"," ")+" fixtures have been created."});
      }

      const stageMatches=all.filter(m=>m.stage===currentStage);
      if(!stageMatches.length)fail(404,"No matches were found for the selected round.");
      if(stageMatches.some(m=>!["completed","disqualified"].includes(m.status)))fail(409,"This round is not finished. Complete or forfeit every match first.");
      const winners=[];
      for(const m of stageMatches){
        let winnerId=m.status==="disqualified"?(m.disqualifiedTeamId===m.teamAId?m.teamBId:m.teamAId):m.winnerTeamId;
        let cursor=m;
        while(!winnerId&&cursor.isDraw===true){
          const child=all.find(x=>x.parentMatchId===cursor.id);
          if(!child)fail(409,"A tied match needs a sudden-death tiebreaker before the next round can be created.");
          if(!["completed","disqualified"].includes(child.status))fail(409,"A sudden-death tiebreaker is still pending.");
          winnerId=child.status==="disqualified"?(child.disqualifiedTeamId===child.teamAId?child.teamBId:child.teamAId):child.winnerTeamId;
          cursor=child;
        }
        if(!winnerId)fail(409,"A match winner could not be determined.");
        winners.push(winnerId);
      }
      const next=nextStage(currentStage);
      if(next==="completed"){
        if(winners.length!==1)fail(409,"The grand final must have exactly one winner.");
        const championSnap=await db.collection("tournamentTeams").doc(winners[0]).get();
        const champion=championSnap.data()||{};
        await tournamentRef.update({stage:"completed",status:"completed",championTeamId:winners[0],championTeamName:champion.teamName||"Champion",completedAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()});
        return res.status(200).json({success:true,champion:champion.teamName||"Champion",message:(champion.teamName||"The winning team")+" are the LA2 Quiz Championship champions!"});
      }
      if(!next)fail(409,"No next round exists for this stage.");
      const newPairs=[];
      for(let i=0;i<winners.length;i+=2){if(!winners[i+1])fail(409,"The number of winners is not even.");newPairs.push([winners[i],winners[i+1]]);}
      const createBatch=db.batch();
      for(const [aId,bId] of newPairs){
        const [aSnap,bSnap]=await Promise.all([db.collection("tournamentTeams").doc(aId).get(),db.collection("tournamentTeams").doc(bId).get()]);
        if(!aSnap.exists||!bSnap.exists)fail(409,"A qualified team record is missing.");
        const a=aSnap.data(),b=bSnap.data(),ref=db.collection("tournamentMatches").doc(randomUUID().replace(/-/g,""));
        createBatch.set(ref,{tournamentId,tournamentTitle:tournament.title,stage:next,roundNumber:1,teamAId:aId,teamBId:bId,
          teamA:{teamName:a.teamName,memberUids:a.memberUids,memberNames:a.memberNames},
          teamB:{teamName:b.teamName,memberUids:b.memberUids,memberNames:b.memberNames},
          participantUids:[...a.memberUids,...b.memberUids],status:"unscheduled",schedulingMode:"separate",createdAt:FieldValue.serverTimestamp()});
      }
      createBatch.update(tournamentRef,{stage:next,status:"knockout",updatedAt:FieldValue.serverTimestamp()});
      await createBatch.commit();
      return res.status(201).json({success:true,stage:next,matchCount:newPairs.length,message:next.replaceAll("_"," ")+" fixtures have been created."});
    }

    if (action === "schedule-match" || action === "schedule-round") {
      if (!isAdmin) fail(403,"Only the Super Admin or an Admin can schedule official matches.");
      if (!tournamentRef) fail(400,"Choose a tournament.");
      const scheduledAt = new Date(body.scheduledAt);
      if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now()-60000) fail(400,"Choose a valid future date and time.");
      const mode = action === "schedule-round" ? "simultaneous" : "separate";
      if (action === "schedule-match") {
        if (!matchRef) fail(400,"Choose a match.");
        const snap=await matchRef.get();
        if(!snap.exists||snap.data().tournamentId!==tournamentId) fail(404,"Match not found.");
        if(!["unscheduled","scheduled"].includes(snap.data().status)) fail(409,"This match can no longer be scheduled.");
        await matchRef.update({status:"scheduled",scheduledAt:Timestamp.fromDate(scheduledAt),schedulingMode:mode,scheduledBy:actor.uid,updatedAt:FieldValue.serverTimestamp()});
        return res.status(200).json({success:true,message:"Match scheduled."});
      }
      const stage=clean(body.stage,20), roundNumber=Number(body.roundNumber||0);
      const snap=await db.collection("tournamentMatches").where("tournamentId","==",tournamentId).get();
      const targets=snap.docs.filter(d=>d.data().stage===stage&&(stage!=="group"||Number(d.data().roundNumber)===roundNumber));
      if(!targets.length) fail(404,"No matches were found for that round.");
      if(targets.some(d=>!["unscheduled","scheduled"].includes(d.data().status)))fail(409,"This round already contains a live, completed or disqualified match and cannot be rescheduled.");
      const batch=db.batch();
      targets.forEach(d=>batch.update(d.ref,{status:"scheduled",scheduledAt:Timestamp.fromDate(scheduledAt),schedulingMode:"simultaneous",scheduledBy:actor.uid,updatedAt:FieldValue.serverTimestamp()}));
      await batch.commit();
      return res.status(200).json({success:true,scheduledCount:targets.length,message:targets.length+" matches scheduled to start together."});
    }

    if (action === "start-round") {
      if (!isAdmin) fail(403,"Only the Super Admin or an Admin can start official rounds.");
      if (!tournamentRef) fail(400,"Choose a tournament.");
      const stage=clean(body.stage,30), roundNumber=Number(body.roundNumber||0);
      const roundSnap=await db.collection("tournamentMatches").where("tournamentId","==",tournamentId).get();
      const targets=roundSnap.docs.filter(d=>d.data().stage===stage&&(stage!=="group"||Number(d.data().roundNumber)===roundNumber));
      if(!targets.length)fail(404,"No matches were found for this round.");
      if(targets.some(d=>d.data().status!=="scheduled"))fail(409,"Every match in this round must be scheduled before starting the round.");
      if(targets.some(d=>!d.data().scheduledAt||d.data().scheduledAt.toDate().getTime()>Date.now()))fail(409,"The scheduled start time has not arrived yet.");
      const scheduleTimes=new Set(targets.map(d=>d.data().scheduledAt.toDate().getTime()));
      if(scheduleTimes.size!==1||targets.some(d=>d.data().schedulingMode!=="simultaneous"))fail(409,"This round was not scheduled as one simultaneous session. Start each separately scheduled match instead.");
      const tSnap=await tournamentRef.get();if(!tSnap.exists)fail(404,"Tournament not found.");
      const tournament=tSnap.data(),now=Date.now(),duration=Math.max(5,Math.min(120,Number(tournament.matchDurationMinutes)||30));
      const prepared=await Promise.all(targets.map(async d=>{
        const m=d.data();
        const [teamA,teamB]=await Promise.all([db.collection("tournamentTeams").doc(m.teamAId).get(),db.collection("tournamentTeams").doc(m.teamBId).get()]);
        if(teamA.data()?.status==="disqualified"||teamB.data()?.status==="disqualified"){
          const dq=teamA.data()?.status==="disqualified"?m.teamAId:m.teamBId;
          await d.ref.update({status:"disqualified",disqualifiedTeamId:dq,winnerTeamId:dq===m.teamAId?m.teamBId:m.teamAId,disqualificationReason:"A team was disqualified earlier in the tournament.",completedAt:FieldValue.serverTimestamp()});
          return null;
        }
        const questions=await getMatchQuestionSet(db,tournament,m);
        return {ref:d.ref,match:m,questions};
      }));
      const ready=prepared.filter(Boolean);
      await Promise.all(ready.map(async item=>{
        await item.ref.update({status:"live",questions:item.questions.map(x=>x.public),answerKey:item.questions.map(x=>x.answer),
          questionCount:item.questions.length,startedAt:Timestamp.fromMillis(now),endsAt:Timestamp.fromMillis(now+duration*60000),
          durationMinutes:duration,securityStrikes:{},spectatorDelaySeconds:60});
        for(const uid of item.match.participantUids||[]) await notify(db,uid,"LA2 tournament round started",item.match.teamA.teamName+" vs "+item.match.teamB.teamName+" has started. Open your match room now.",{type:"tournament_match",matchId:item.ref.id});
      }));
      return res.status(200).json({success:true,startedCount:ready.length,forfeitedCount:targets.length-ready.length,message:ready.length+" matches started simultaneously."});
    }

    if (action === "start-match") {
      if (!isAdmin) fail(403,"Only the Super Admin or an Admin can start official matches.");
      if (!matchRef) fail(400,"Choose a match.");
      const snap=await matchRef.get();
      if(!snap.exists) fail(404,"Match not found.");
      const match=snap.data();
      if(match.status!=="scheduled") fail(409,"This match is not scheduled or has already started.");
      if(!match.scheduledAt || match.scheduledAt.toDate().getTime()>Date.now()) fail(409,"This match is not due to start yet.");
      const [tSnap,teamASnap,teamBSnap]=await Promise.all([
        db.collection("tournaments").doc(match.tournamentId).get(),
        db.collection("tournamentTeams").doc(match.teamAId).get(),
        db.collection("tournamentTeams").doc(match.teamBId).get()
      ]);
      if(!tSnap.exists) fail(404,"Tournament not found.");
      if(teamASnap.data()?.status==="disqualified"||teamBSnap.data()?.status==="disqualified"){
        const dq=teamASnap.data()?.status==="disqualified"?match.teamAId:match.teamBId;
        await matchRef.update({status:"disqualified",disqualifiedTeamId:dq,winnerTeamId:dq===match.teamAId?match.teamBId:match.teamAId,disqualificationReason:"A team was disqualified earlier in the tournament.",completedAt:FieldValue.serverTimestamp()});
        return res.status(200).json({success:true,message:"This match is a forfeit because one team was disqualified earlier."});
      }
      const t=tSnap.data(), selected=await getMatchQuestionSet(db,t,match);
      const now=Date.now(), duration=Math.max(5,Math.min(120,Number(match.durationMinutes||t.matchDurationMinutes)||30));
      await matchRef.update({
        status:"live",questions:selected.map(x=>x.public),answerKey:selected.map(x=>x.answer),
        questionCount:selected.length,startedAt:Timestamp.fromMillis(now),endsAt:Timestamp.fromMillis(now+duration*60000),
        durationMinutes:duration,securityStrikes:{},spectatorDelaySeconds:60
      });
      for(const uid of match.participantUids||[]) await notify(db,uid,"LA2 tournament match started",match.teamA.teamName+" vs "+match.teamB.teamName+" has started. Open your match room now.",{type:"tournament_match",matchId});
      return res.status(200).json({success:true,message:"Match started with "+selected.length+" identical randomized questions for all eight players."});
    }

    if (action === "get-match") {
      if (!matchRef) fail(400,"Choose a match.");
      let snap=await matchRef.get();
      if(!snap.exists) fail(404,"Match not found.");
      let match=snap.data();
      if(!(match.participantUids||[]).includes(actor.uid)) fail(403,"You are not a player in this match.");
      match=await finalizeIfExpired(db,matchRef,match);
      const attemptSnap=await matchRef.collection("attempts").doc(actor.uid).get();
      const attempt=attemptSnap.exists?attemptSnap.data():null;
      return res.status(200).json({
        id:matchId,stage:match.stage,status:match.status,teamAId:match.teamAId,teamBId:match.teamBId,teamA:match.teamA,teamB:match.teamB,
        startedAt:match.startedAt?.toDate?.().toISOString?.()||null,endsAt:match.endsAt?.toDate?.().toISOString?.()||null,
        questions:match.status==="live"?publicQuestions(match):[],
        submitted:!!attempt,score:attempt?.score??null,total:attempt?.total??match.questionCount??0,
        warningCount:Number(match.securityStrikes?.[actor.uid]||0),disqualificationReason:match.disqualificationReason||"",
        result:match.status==="completed"?{teamAScore:match.teamAScore,teamBScore:match.teamBScore,winnerTeamId:match.winnerTeamId,isDraw:match.isDraw}:null
      });
    }

    if (action === "submit-match") {
      if (!matchRef) fail(400,"Choose a match.");
      const answers=body.answers;
      const snap=await matchRef.get();
      if(!snap.exists) fail(404,"Match not found.");
      const match=snap.data();
      if(match.status!=="live") fail(409,"This match is not accepting answers.");
      if(!match.participantUids?.includes(actor.uid)) fail(403,"You are not a player in this match.");
      if(match.endsAt?.toDate?.().getTime()<=Date.now()) fail(409,"The match timer has ended.");
      if(!Array.isArray(answers)||answers.length!==match.questions.length||answers.some(x=>!Number.isInteger(Number(x))||Number(x)<-1||Number(x)>4)) fail(400,"Submit one valid answer for each question.");
      const score=answers.reduce((n,value,i)=>n+(Number(value)===Number(match.answerKey[i].answerIndex)?1:0),0);
      const attemptRef=matchRef.collection("attempts").doc(actor.uid);
      await db.runTransaction(async tx=>{
        const old=await tx.get(attemptRef);
        if(old.exists) fail(409,"You have already submitted your answers.");
        tx.create(attemptRef,{uid:actor.uid,answers:answers.map(Number),score,total:answers.length,submittedAt:FieldValue.serverTimestamp()});
      });
      const all=await matchRef.collection("attempts").get();
      if((match.participantUids||[]).every(uid=>all.docs.some(d=>d.id===uid))) await finalizeIfExpired(db,matchRef,{...match,endsAt:Timestamp.fromMillis(Date.now()-1)});
      return res.status(200).json({success:true,score,total:answers.length,message:"Your answers have been submitted securely."});
    }

    if (action === "spectate") {
      if (!matchRef) fail(400,"Choose a match.");
      const snap=await matchRef.get();
      if(!snap.exists) fail(404,"Match not found.");
      const match=snap.data();
      if((match.participantUids||[]).includes(actor.uid)) fail(409,"Players should open their match room, not spectator mode.");
      const supportersSnap=await matchRef.collection("supporters").get();
      const delayMs=60000,cutoff=Date.now()-delayMs;
      const attemptSnap=match.status==="live"?await matchRef.collection("attempts").get():null;
      const published=attemptSnap?attemptSnap.docs.filter(d=>d.data().submittedAt?.toDate?.().getTime()<=cutoff):[];
      const provisionalAverage=team=>{
        const scores=(team.memberUids||[]).map(uid=>{const row=published.find(d=>d.id===uid);return row?Number(row.data().score||0):0;});
        return scores.reduce((a,b)=>a+b,0)/4;
      };
      const scores=match.status==="completed"
        ?{teamAScore:match.teamAScore,teamBScore:match.teamBScore,winnerTeamId:match.winnerTeamId,provisional:false}
        :published.length?{teamAScore:provisionalAverage(match.teamA),teamBScore:provisionalAverage(match.teamB),provisional:true,visibleSubmissions:published.length}:null;
      return res.status(200).json({
        id:matchId,stage:match.stage,status:match.status,teamAId:match.teamAId,teamBId:match.teamBId,
        teamA:{teamName:match.teamA.teamName,memberNames:match.teamA.memberNames},
        teamB:{teamName:match.teamB.teamName,memberNames:match.teamB.memberNames},
        supporterCounts:{teamA:supportersSnap.docs.filter(d=>d.data().teamId===match.teamAId).length,teamB:supportersSnap.docs.filter(d=>d.data().teamId===match.teamBId).length},
        submittedCount:match.status==="live"?published.length:null,
        scores
      });
    }

    if (action === "support-team") {
      if (!matchRef) fail(400,"Choose a match.");
      const teamId=safeId(body.teamId), snap=await matchRef.get();
      if(!snap.exists) fail(404,"Match not found.");
      const match=snap.data();
      if((match.participantUids||[]).includes(actor.uid)) fail(409,"Players cannot support a team in their own match.");
      if(![match.teamAId,match.teamBId].includes(teamId)) fail(400,"Choose one of the teams in this match.");
      await matchRef.collection("supporters").doc(actor.uid).set({uid:actor.uid,teamId,updatedAt:FieldValue.serverTimestamp()});
      return res.status(200).json({success:true,message:"Your support has been recorded."});
    }

    if (action === "security-event") {
      if (!matchRef) fail(400,"Choose a match.");
      const eventType=clean(body.eventType,40);
      if(!["visibility_hidden","page_exit","fullscreen_exit"].includes(eventType)) fail(400,"Unsupported security event.");
      const matchSnap=await matchRef.get();
      if(!matchSnap.exists) fail(404,"Match not found.");
      const match=matchSnap.data();
      if(match.status!=="live"||!match.participantUids?.includes(actor.uid)) fail(409,"This match is not active for your account.");
      const eventId=safeId(body.eventId)||randomUUID().replace(/-/g,"");
      const eventRef=matchRef.collection("securityEvents").doc(actor.uid+"_"+eventId);
      let newStrike=0, team=null, disqualified=false, duplicateEvent=false;
      await db.runTransaction(async tx=>{
        const [fresh,oldEvent]=await Promise.all([tx.get(matchRef),tx.get(eventRef)]);
        if(oldEvent.exists){newStrike=Number(fresh.data()?.securityStrikes?.[actor.uid]||0);team=fresh.data()?.teamA?.memberUids?.includes(actor.uid)?fresh.data().teamAId:fresh.data()?.teamBId;duplicateEvent=true;return;}
        if(!fresh.exists||fresh.data().status!=="live") fail(409,"This match is no longer live.");
        const data=fresh.data(), strikes={...(data.securityStrikes||{})};
        newStrike=Number(strikes[actor.uid]||0)+1;strikes[actor.uid]=newStrike;
        const teamId=data.teamA.memberUids.includes(actor.uid)?data.teamAId:data.teamBId;
        team=teamId;
        const updates={securityStrikes:strikes,updatedAt:FieldValue.serverTimestamp()};
        if(newStrike>=3){updates.status="disqualified";updates.disqualifiedUid=actor.uid;updates.disqualifiedTeamId=teamId;updates.disqualifiedAt=FieldValue.serverTimestamp();updates.disqualificationReason="Third security warning: "+eventType;disqualified=true;}
        tx.update(matchRef,updates);
        tx.create(eventRef,{uid:actor.uid,eventType,strike:newStrike,createdAt:FieldValue.serverTimestamp(),userAgent:clean(body.userAgent,240)});
      });
      if(duplicateEvent)return res.status(200).json({success:true,warning:newStrike,disqualified:false,message:"This security event was already recorded."});
      const playerName=await getProfileName(db,actor.uid);
      const teamData=team===match.teamAId?match.teamA:match.teamB;
      if(disqualified){
        await db.collection("tournamentTeams").doc(team).set({status:"disqualified",disqualifiedAt:FieldValue.serverTimestamp(),disqualificationReason:"Player "+playerName+" received three match security warnings."},{merge:true});
        const message="Player "+playerName+" was disqualified after the third security warning for attempting to leave the active match page. Their team, "+teamData.teamName+", has been disqualified from the tournament.";
        await matchRef.update({disqualificationReason:message});
        for(const uid of teamData.memberUids||[]) await notify(db,uid,"Team disqualified — LA2 Quiz Championship",message,{type:"tournament_disqualification",matchId,playerUid:actor.uid});
        return res.status(200).json({success:true,warning:newStrike,disqualified:true,message});
      }
      await notify(db,actor.uid,"LA2 tournament security warning "+newStrike+"/3","You attempted to leave the active match page. Warning "+newStrike+" of 3. A third warning disqualifies your entire team.",{type:"tournament_security_warning",matchId});
      return res.status(200).json({success:true,warning:newStrike,disqualified:false,message:"Security warning "+newStrike+" of 3. Return to the match. A third warning disqualifies your team."});
    }

    if (action === "admin-security-report") {
      if (!isAdmin) fail(403,"Admin access required.");
      if (!matchRef) fail(400,"Choose a match.");
      const [events,matchSnap]=await Promise.all([matchRef.collection("securityEvents").orderBy("createdAt","desc").limit(100).get(),matchRef.get()]);
      if(!matchSnap.exists) fail(404,"Match not found.");
      return res.status(200).json({events:await Promise.all(events.docs.map(async d=>({id:d.id,...d.data(),playerName:await getProfileName(db,d.data().uid),createdAt:d.data().createdAt?.toDate?.().toISOString?.()||null}))),matchStatus:matchSnap.data().status});
    }

    return res.status(400).json({error:"Unknown tournament match action."});
  } catch(error) {
    const status=Number(error.statusCode)||409;
    if(status>=500) console.error("LA2 tournament match error:",error);
    return res.status(status).json({error:status>=500?"Tournament match service is temporarily unavailable. Please try again.":error.message});
  }
}
