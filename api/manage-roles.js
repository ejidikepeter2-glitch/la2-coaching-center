import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const OWNER_EMAIL = "peterejidike53@gmail.com";
const ALLOWED_ROLES = new Set(["student","admin","moderator","class_rep","class_assistant_rep"]);
const clean = value => String(value || "").trim();
function getAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
  return initializeApp({ credential: cert(JSON.parse(raw)) });
}
export default async function handler(req,res) {
  if(req.method!=="POST") return res.status(405).json({error:"Method not allowed"});
  try {
    const token=(req.headers.authorization||"").startsWith("Bearer ")?req.headers.authorization.slice(7):"";
    if(!token) return res.status(401).json({error:"Sign in as the Super Admin first."});
    const app=getAdmin(),auth=getAuth(app),db=getFirestore(app);
    const actor=await auth.verifyIdToken(token);
    if(clean(actor.email).toLowerCase()!==OWNER_EMAIL) return res.status(403).json({error:"Only the Super Admin can assign or remove staff roles."});
    const body=req.body||{},action=clean(body.action);
    if(action==="list"){
      const users=await auth.listUsers(1000);
      const rows=await Promise.all(users.users.map(async u=>{
        const snap=await db.collection("users").doc(u.uid).get();
        const data=snap.exists?snap.data():{};
        return {uid:u.uid,email:u.email||"",displayName:clean(data.displayName||data.name||u.displayName||u.email),role:clean(data.role||"student"),disabled:!!u.disabled};
      }));
      rows.sort((a,b)=>a.displayName.localeCompare(b.displayName));
      return res.status(200).json({users:rows});
    }
    if(action==="set-role"){
      const uid=clean(body.uid),role=clean(body.role).toLowerCase();
      if(!uid||uid.includes("/")||uid===actor.uid) return res.status(400).json({error:"Choose a valid account other than your own."});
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
      return res.status(200).json({success:true,message:"Role updated to "+role.replace(/_/g," ")+".",uid,role});
    }
    return res.status(400).json({error:"Unknown role-management action."});
  } catch(error) {
    console.error("LA2 role management failed:",error);
    return res.status(500).json({error:error?.message||"Could not complete role management."});
  }
}
