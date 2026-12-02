import assert from 'node:assert/strict';

export async function verifyHomeActivity(db, query) {
  await db.exec(`BEGIN; UPDATE optimat.operation_imports SET active=false;
    INSERT INTO optimat.operation_imports(id,source,filename,file_sha256,parser_version,provider_id,row_count,date_from,date_to,active,quality_report)
    VALUES('home-test','LINK','synthetic','test','test',2006,0,'2025-07-01','2025-07-31',true,'{}');`);
  let row = 1;
  async function add(client, day, start, end, reverse=false, status='A', same=false) {
    row++;
    const home = 'HOME '+client;
    const activity = same ? home : 'ACTIVITY '+client;
    const origin = reverse ? activity : home, destination = reverse ? home : activity;
    await db.query(`INSERT INTO optimat.operation_trips(import_id,source_row,client_id,service_date,status,origin_address,origin_zip,destination_address,destination_zip,origin_city,destination_city,origin_lat,origin_lng,destination_lat,destination_lng,pickup_depart_time,dropoff_arrive_time)
      VALUES('home-test',$1,$2,$3,$4,$5,'00000',$6,'00000',$7,$8,38,-122,38.1,-122.1,$9,$10)`,
      [row,client,`2025-07-${String(day).padStart(2,'0')}`,status,origin,destination,reverse?'ACTIVITY CITY':'HOME CITY',reverse?'HOME CITY':'ACTIVITY CITY',start,end]);
    for(const kind of ['origins','destinations']) {
      const isHome = (kind==='origins')!==reverse;
      await db.query(`INSERT INTO optimat.operation_spatial_cells VALUES('home-test',$1,$2,$3,4000,$4,'census_street_interpolation')`,[row,kind,isHome?1001:2001,(isHome?'home-':'activity-')+client]);
    }
  }
  for(let c=0;c<10;c++) for(let day=1;day<=3;day++) {
    await add('client'+c,day,'08:00','09:00');
    await add('client'+c,day,'16:00','17:00',true);
  }
  await add('client0',4,'16:00','17:00',true,'SINGLE');
  await add('client0',5,'10:00','11:00',false,'A',true);
  await add(null,4,'05:00','06:00');
  await add(null,4,'04:59','05:30');
  await add(null,4,'12:00','13:00');
  const data=await query(new URLSearchParams());
  const home=data.home_activity;
  assert.equal(home.quality.classified,62,'Both legs and an unpaired return record must be classified');
  assert.equal(home.quality.profiles,10);
  assert.equal(home.quality.morning_assumed,1,'Only 05:00 is eligible among the three boundary records');
  assert.equal(home.quality.unresolved_endpoints,1,'Same-address endpoints must not become an activity');
  assert.equal(home.cities.filter(c=>c.city==='HOME CITY').reduce((n,c)=>n+c.origin_total,0),62);
  assert.equal(home.cities.filter(c=>c.city==='ACTIVITY CITY').reduce((n,c)=>n+c.destination_total,0),62);
  assert.ok(home.cities.filter(c=>c.city==='HOME CITY').every(c=>c.destination_total===0),'Return destinations stay home');
  assert.equal(home.cells.length,2);
  assert.equal(home.cells.filter(c=>c.origins>0).length,1,'Return spatial endpoint must map into the home cell');
  assert.equal(home.cells.filter(c=>c.destinations>0).length,1);
  assert.ok(home.cells.every(c=>!c.comparable),'Absent role cells must not be published as comparable differences');
  assert.equal(home.origins,62,'One full observation month');
  assert.ok(!/client_id|source_row|home_key|address|location_key/.test(JSON.stringify(home)));
  const single=(await query(new URLSearchParams({status:'SINGLE'}))).home_activity;
  assert.equal(single.quality.classified,1,'Status filter must not erase evidence from other records');
  assert.equal(single.cells.length,0,'Sparse role maps must remain suppressed');
  const short=(await query(new URLSearchParams({date_to:'2025-07-02'}))).home_activity;
  assert.equal(short.quality.profile_classified,0,'Two days are insufficient for a profile');
  const afternoon=(await query(new URLSearchParams({hour_from:'16',hour_to:'18'}))).home_activity;
  assert.equal(afternoon.origin_total,31);
  assert.equal(afternoon.destination_total,31);
  const switched=(await query(new URLSearchParams({mode:'destinations'}))).home_activity;
  assert.deepEqual(switched,home,'Role classification is independent of endpoint map buttons');
  await db.exec(`UPDATE optimat.operation_trips SET origin_address=destination_address,destination_address=origin_address
    WHERE import_id='home-test' AND client_id='client0' AND service_date='2025-07-03';`);
  const conflict=(await query(new URLSearchParams())).home_activity;
  assert.equal(conflict.quality.profiles,9,'Conflicting daily home evidence must not produce a confident profile');
  assert.equal(conflict.quality.classified,58);
  await db.exec('ROLLBACK');
  console.log('Home/activity direction, single-record, privacy, time, and coverage tests passed.');
}
