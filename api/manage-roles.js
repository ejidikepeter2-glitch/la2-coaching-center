import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const OWNER_EMAIL = "peterejidike53@gmail.com";
const ALLOWED_ROLES = new Set(["student","admin","moderator","class_rep","class_assistant_rep"]);
const CLASS_STAFF_ROLES = new Set(["class_rep","class_assistant_rep"]);
const clean = value => String(value || "").trim();
function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}
function safeDocId(value) {
  const text = clean(value);
  if (!text || text.length > 128 || text.includes("/")) return "";
  return text;
}
export default async function handler(req,res) {
  if(req.method!=="POST") return res.status(405).json({error:"Method not allowed"});
  try {
    const token=(req.headers.authorization||"").startsWith("Bearer ")?req.headers.authorization.slice(7):"";
    if(!token) return res.status(401).json({error:"Sign in as the Super Admin first."});
    const app=getAdmin(),auth=getAuth(app),db=getFirestore(app);
    const actor=await auth.verifyIdToken(token);
    if(clean(actor.email).toLowerCase()!==OWNER_EMAIL) return res.status(403).json({error:"Only the Super Admin can assign staff roles and class responsibilities."});
    const body=req.body||{},action=clean(body.action);
    if(action==="list"){
      // Fetch Auth users once, then batch-read their Firestore profiles instead of
      // issuing one network round-trip per account (the previous N+1 bottleneck).
      const authUsers=await auth.listUsers(1000);
      const userRefs=authUsers.users.map(u=>db.collection("users").doc(u.uid));
      const profileSnaps=userRefs.length?await db.getAll(...userRefs):[];
      const users=authUsers.users.map((u,index)=>{
        const snap=profileSnaps[index],data=snap?.exists?snap.data():{};
        return {uid:u.uid,email:u.email||"",displayName:clean(data.displayName||data.name||u.displayName||u.email),role:clean(data.role||"student"),disabled:!!u.disabled};
      });
      users.sort((a,b)=>a.displayName.localeCompare(b.displayName));
      return res.status(200).json({users,nextPageToken:authUsers.pageToken||null});
    }
    if(action==="class-data"){
      // Class assignment UI only needs class-staff profiles, not every Auth user.
      const [staffSnap,classesSnap,assignmentsSnap]=await Promise.all([
        db.collection("users").where("role","in",["class_rep","class_assistant_rep"]).limit(500).get(),
        db.collection("classes").limit(500).get(),
        db.collection("classStaffAssignments").limit(1000).get()
      ]);
      const staffDocs=staffSnap.docs;
      const authRecords=await Promise.all(staffDocs.map(async d=>{
        try{return await auth.getUser(d.id);}catch(_){return null;}
      }));
      const users=staffDocs.map((d,index)=>{
        const data=d.data(),u=authRecords[index];
        return {uid:d.id,email:clean(data.email||u?.email),displayName:clean(data.displayName||data.name||u?.displayName||data.email||d.id),role:clean(data.role),disabled:!!u?.disabled};
      }).filter(u=>CLASS_STAFF_ROLES.has(u.role)).sort((a,b)=>a.displayName.localeCompare(b.displayName));
      const classes=classesSnap.docs.map(d=>({id:d.id,title:clean(d.data().title||d.data().name||d.data().subject||"Untitled class"),subject:clean(d.data().subject)}));
      classes.sort((a,b)=>a.title.localeCompare(b.title));
      const assignments=assignmentsSnap.docs.map(d=>({id:d.id,...d.data()}));
      return res.status(200).json({users,classes,assignments});
    }
    if(action==="set-role"){
      const uid=safeDocId(body.uid),role=clean(body.role).toLowerCase();
      if(!uid||uid===actor.uid) return res.status(400).json({error:"Choose a valid account other than your own."});
      if(!ALLOWED_ROLES.has(role)) return res.status(400).json({error:"That role is not available."});
      const targetAuth=await auth.getUser(uid);
      if(clean(targetAuth.email).toLowerCase()===OWNER_EMAIL) return res.status(403).json({error:"The Super Admin account cannot be changed."});
      const userRef=db.collection("users").doc(uid),profileRef=db.collection("publicProfiles").doc(uid);
      await db.runTransaction(async tx=>{
        const snap=await tx.get(userRef);
        const previousRole=clean(snap.data()?.role||"student");
        tx.set(userRef,{role,roleUpdatedAt:FieldValue.serverTimestamp(),roleUpdatedBy:actor.uid},{merge:true});
        tx.set(profileRef,{role,updatedAt:FieldValue.serverTimestamp()},{merge:true});
        tx.set(db.collection("moderationActions").doc(),{
          action:"role_changed",targetUid:uid,targetEmail:targetAuth.email||"",
          previousRole,newRole:role,performedBy:actor.uid,performedByEmail:clean(actor.email).toLowerCase(),
          createdAt:FieldValue.serverTimestamp()
        });
      });
      if(!CLASS_STAFF_ROLES.has(role)){
        const oldAssignments=await db.collection("classStaffAssignments").where("userUid","==",uid).get();
        const batch=db.batch();
        oldAssignments.docs.forEach(d=>batch.delete(d.ref));
        if(!oldAssignments.empty) await batch.commit();
      }
      return res.status(200).json({success:true,message:"Role updated to "+role.replace(/_/g," ")+".",uid,role});
    }
    if(action==="assign-class"){
      const uid=safeDocId(body.uid),classId=safeDocId(body.classId),role=clean(body.role).toLowerCase();
      if(!uid||!classId||!CLASS_STAFF_ROLES.has(role)) return res.status(400).json({error:"Choose a valid class, staff member and class-staff role."});
      const targetAuth=await auth.getUser(uid);
      const userSnap=await db.collection("users").doc(uid).get();
      if(!userSnap.exists||clean(userSnap.data()?.role).toLowerCase()!==role) return res.status(409).json({error:"Assign the matching Class Rep or Assistant Rep role to this account first."});
      const classRef=db.collection("classes").doc(classId),classSnap=await classRef.get();
      if(!classSnap.exists) return res.status(404).json({error:"The selected class could not be found."});
      const classTitle=clean(classSnap.data().title||classSnap.data().name||classSnap.data().subject||"Class");
      const assignmentId=classId+"_"+uid;
      await db.collection("classStaffAssignments").doc(assignmentId).set({
        classId,userUid:uid,userEmail:clean(targetAuth.email).toLowerCase(),userName:clean(userSnap.data().displayName||targetAuth.displayName||targetAuth.email),
        role,classTitle,assignedBy:actor.uid,assignedAt:FieldValue.serverTimestamp()
      });
      await db.collection("moderationActions").add({
        action:"class_staff_assigned",targetUid:uid,targetEmail:targetAuth.email||"",classId,classTitle,newRole:role,
        performedBy:actor.uid,performedByEmail:clean(actor.email).toLowerCase(),createdAt:FieldValue.serverTimestamp()
      });
      return res.status(200).json({success:true,message:clean(targetAuth.displayName||targetAuth.email)+" assigned to "+classTitle+".",assignmentId});
    }
    if(action==="remove-class"){
      const classId=safeDocId(body.classId),uid=safeDocId(body.uid);
      if(!classId||!uid) return res.status(400).json({error:"Choose a valid class assignment."});
      const ref=db.collection("classStaffAssignments").doc(classId+"_"+uid),snap=await ref.get();
      if(!snap.exists) return res.status(404).json({error:"That class assignment no longer exists."});
      const data=snap.data();
      await ref.delete();
      await db.collection("moderationActions").add({
        action:"class_staff_removed",targetUid:uid,targetEmail:data.userEmail||"",classId,classTitle:data.classTitle||"",
        previousRole:data.role||"",performedBy:actor.uid,performedByEmail:clean(actor.email).toLowerCase(),createdAt:FieldValue.serverTimestamp()
      });
      return res.status(200).json({success:true,message:"Class responsibility removed."});
    }
    return res.status(400).json({error:"Unknown role-management action."});
  } catch(error) {
    console.error("LA2 role management failed:",error);
    return res.status(500).json({error:error?.message||"Could not complete role management."});
  }
}
