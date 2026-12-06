'use strict';
// Sandbox-only verified star ratings. No personal details or free text collected.
const ddl=[`CREATE TABLE IF NOT EXISTS pilot_paid_ratings (
 booking_id BIGINT PRIMARY KEY REFERENCES deferred_bookings(id),
 stars SMALLINT NOT NULL CHECK(stars BETWEEN 1 AND 5), created_at TIMESTAMPTZ NOT NULL DEFAULT now())`];
const validStars=stars=>Number.isInteger(stars)&&stars>=1&&stars<=5;
async function withRatings(pool,listings){
 if(!listings.length)return listings;
 const ids=[...new Set(listings.map(x=>String(x.business_id)))];
 const ratings=await pool.query(`SELECT l.business_id,ROUND(AVG(r.stars),1)::float AS rating,COUNT(*)::int AS rating_count
 FROM pilot_paid_ratings r JOIN deferred_bookings d ON d.id=r.booking_id JOIN listings l ON l.id=d.listing_id
 WHERE l.business_id=ANY($1::bigint[]) AND d.status='paid' AND d.paid_at IS NOT NULL AND d.confirmed_at IS NOT NULL
 GROUP BY l.business_id`,[ids]);
 const map=new Map(ratings.rows.map(x=>[String(x.business_id),x]));
 return listings.map(x=>({...x,rating:map.get(String(x.business_id))?.rating??null,rating_count:map.get(String(x.business_id))?.rating_count??0}));
}
function install(app,{pool,requireDb,requireUser,safe,forbidden}){
 app.post('/api/pilot/ratings/:id',requireDb,requireUser('customer'),safe(async(req,res)=>{
  const id=req.params.id,stars=req.body?.stars;
  if(!/^[1-9]\d{0,17}$/.test(id)||!validStars(stars))return forbidden(res,'Choose 1 to 5 stars.',400);
  // Lock booking while checking ownership and settled status, then insert once.
  const result=await pool.query(`WITH eligible AS (
   SELECT id FROM deferred_bookings WHERE id=$1 AND customer_id=$2 AND status='paid' AND paid_at IS NOT NULL AND confirmed_at IS NOT NULL FOR UPDATE
  ) INSERT INTO pilot_paid_ratings(booking_id,stars) SELECT id,$3 FROM eligible ON CONFLICT(booking_id) DO NOTHING RETURNING stars`,[id,req.user.id,stars]);
  if(!result.rowCount)return forbidden(res,'Rating unavailable: only your own completed and paid test booking may be rated once.',409);
  res.status(201).json({stars:result.rows[0].stars});
 }));
}
module.exports={ddl,validStars,withRatings,install};
