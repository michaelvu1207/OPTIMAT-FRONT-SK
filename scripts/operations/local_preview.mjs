/** Run the production SQL against a private, in-memory PostgreSQL preview. */
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { verifyHomeActivity } from './verify_home_activity.mjs';
const root = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const modulePath = args[0];
if (!modulePath) throw new Error('Usage: node scripts/operations/local_preview.mjs <pglite module path> [--verify-only | --fixtures-only | --home-only]');
const { PGlite } = await import(pathToFileURL(path.resolve(modulePath)).href);
const require = createRequire(path.join(root, 'infra/package.json'));
const { build } = require('esbuild');
const output = path.join(root, 'scripts/operations/output/spatial');
await build({ stdin: { contents: "export { dashboardQuery } from './infra/lambda/trip-records/operations.ts';", resolveDir: root, loader: 'ts' },
  bundle: true, packages: 'external', platform: 'node', format: 'esm', outfile: path.join(root, 'infra/.aws-sam/operations-preview.mjs') });
const { dashboardQuery } = await import(pathToFileURL(path.join(root, 'infra/.aws-sam/operations-preview.mjs')).href);
const db = new PGlite();
await db.exec('CREATE SCHEMA optimat; CREATE TABLE optimat.providers(provider_id integer PRIMARY KEY,provider_name text);');
const names = { LINK: [2006,'LINK Paratransit'], WESTCAT: [1003,'WestCAT'], TDT: [1002,'Tri Delta Transit'], MM: [4021,'Mobility Matters'] };
for (const [id,name] of Object.values(names)) await db.query('INSERT INTO optimat.providers VALUES ($1,$2)',[id,name]);
for (const file of ['0005_link_operations.sql','0006_agency_operations.sql','0007_operation_spatial_cells.sql']) {
  await db.exec(await fs.readFile(path.join(root,'infra/migrations',file),'utf8'));
}
async function verifySpatialThresholds() {
  // Test privacy thresholds with controlled records using the real dashboard SQL.
  await db.exec('BEGIN; UPDATE optimat.operation_imports SET active=false');
  await db.exec(`INSERT INTO optimat.operation_imports(id,source,filename,file_sha256,parser_version,provider_id,row_count,date_from,date_to,active,quality_report)
    VALUES('threshold-test','MM','synthetic','test','test',4021,59,'2025-07-01','2025-07-01',true,'{}')`);
  let rowNumber=2;
  for (const [x,total,locations] of [[-10000,19,5],[-10001,20,4],[-10002,20,5]]) {
    for(let i=0;i<total;i++) {
      await db.query("INSERT INTO optimat.operation_trips(import_id,source_row,service_date,status) VALUES('threshold-test',$1,'2025-07-01',$2)",[rowNumber,i<9?'B':'A']);
      await db.query("INSERT INTO optimat.operation_spatial_cells VALUES('threshold-test',$1,'origins',$2,4000,$3,'census_street_interpolation')",[rowNumber,x,'area-'+(i%locations)]);
      rowNumber++;
    }
  }
  const threshold=await query(new URLSearchParams({provider_id:'4021',mode:'origins'}));
  if(threshold.spatial_analysis.cells.length!==1 || threshold.spatial_analysis.cells[0].count!==20) throw new Error('Privacy threshold boundary failed');
  assert.equal(threshold.demand_comparison.cells.length,1);
  assert.equal(threshold.demand_comparison.cells[0].comparable,false,'Missing destination must not be treated as zero');
  assert.ok(Math.abs(threshold.demand_comparison.coverage[0].months-1/31)<1e-10);
  assert.ok(Math.abs(threshold.demand_comparison.cells[0].origins-620)<1e-6,'Round counts before monthly normalization');
  const subset=await query(new URLSearchParams({provider_id:'4021',mode:'origins',status:'B'}));
  if(subset.spatial_analysis.cells.length!==0) throw new Error('Filter subsets bypassed privacy suppression');
  assert.equal(subset.demand_comparison.cells.length,0);
  assert.deepEqual(subset.demand_comparison.coverage,threshold.demand_comparison.coverage,'Status must not shrink the denominator');
  // Unequal reporting periods: average each provider before combining.
  await db.exec(`UPDATE optimat.operation_imports SET date_to='2025-12-31' WHERE id='threshold-test';
    INSERT INTO optimat.operation_imports(id,source,filename,file_sha256,parser_version,provider_id,row_count,date_from,date_to,active,quality_report)
    VALUES('monthly-test','TDT','synthetic','test','test',1002,1,'2025-07-01','2025-09-30',true,'{}');
    INSERT INTO optimat.operation_trips(import_id,source_row,service_date) VALUES('monthly-test',2,'2025-07-01');`);
  const monthly=await query(new URLSearchParams());
  assert.ok(Math.abs(monthly.demand_comparison.origins-(59/6+1/3))<1e-9);
  const partial=await query(new URLSearchParams({date_from:'2025-07-01',date_to:'2025-07-15'}));
  assert.ok(partial.demand_comparison.coverage.every(c=>Math.abs(c.months-15/31)<1e-9));
  const outside=await query(new URLSearchParams({date_from:'2030-01-01'}));
  assert.equal(outside.demand_comparison.origins,0);
  assert.equal(outside.demand_comparison.coverage.length,0);
  await db.exec(`INSERT INTO optimat.operation_spatial_cells
    SELECT import_id,source_row,'destinations',cell_x,cell_y,location_key,precision
    FROM optimat.operation_spatial_cells WHERE import_id='threshold-test' AND cell_x=-10002;`);
  const matched=await query(new URLSearchParams());
  assert.equal(matched.demand_comparison.cells[0].comparable,true,'Both safe sides can be compared');
  await db.exec(`INSERT INTO optimat.operation_spatial_cells
    VALUES('monthly-test',2,'origins',-10002,4000,'sparse','census_street_interpolation');`);
  const withheld=await query(new URLSearchParams());
  assert.equal(withheld.demand_comparison.cells[0].comparable,false,'A suppressed provider must not disappear into a false zero');
  // Raw spatial coverage follows actual trip dates even outside the import's reported window.
  await db.exec(`INSERT INTO optimat.operation_trips(import_id,source_row,service_date)
    VALUES ('monthly-test',3,'2027-01-01');
    INSERT INTO optimat.operation_spatial_cells VALUES ('monthly-test',3,'origins',1,1,'area','census_street_interpolation');`);
  const beyond = await query(new URLSearchParams({section:'map',date_from:'2027-01-01'}));
  assert.equal(beyond.spatial_analysis.geocoded_events,1);
  assert.equal(beyond.demand_comparison.origin_geocoded,0);
  assert.equal(beyond.demand_comparison.origin_total,0);
  await db.exec('ROLLBACK');
}
await verifyHomeActivity(db, params => query(params, 'home-activity'));
if (!args.includes('--home-only')) await verifySpatialThresholds();
if (args.includes('--fixtures-only') || args.includes('--home-only')) { await db.close(); process.exit(0); }
const rows = (await fs.readFile(path.join(output,'records.ndjson'),'utf8')).trim().split('\n').map(JSON.parse);
for (const source of Object.keys(names)) {
  const selected = rows.filter(r => r.source === source);
  const dates = selected.map(r => r.service_date).sort();
  await db.query(`INSERT INTO optimat.operation_imports(id,source,filename,file_sha256,parser_version,provider_id,row_count,date_from,date_to,active,quality_report)
    VALUES($1,$2,$3,'local-preview','local-preview',$4,$5,$6,$7,true,$8)`,
    ['preview-'+source,source,source+' reviewed local export',names[source][0],selected.length,dates[0],dates.at(-1),JSON.stringify({ record_unit: source==='MM'?'ride':'booking' })]);
}
const spatial = [];
for (const r of rows) {
  r.import_id = 'preview-'+r.source;
  for (const kind of ['origin','destination']) if (r[kind+'_cell']) {
    spatial.push({ import_id:r.import_id,source_row:r.source_row,kind:kind+'s',cell_x:r[kind+'_cell'][0],cell_y:r[kind+'_cell'][1],
      location_key:r[kind+'_location_key'],precision:r[kind+'_precision'] });
  }
}
await db.exec('BEGIN');
for (let start=0;start<rows.length;start+=2000) await db.query('INSERT INTO optimat.operation_trips SELECT * FROM jsonb_populate_recordset(NULL::optimat.operation_trips,$1)',[JSON.stringify(rows.slice(start,start+2000))]);
for (let start=0;start<spatial.length;start+=2000) await db.query('INSERT INTO optimat.operation_spatial_cells SELECT * FROM jsonb_populate_recordset(NULL::optimat.operation_spatial_cells,$1)',[JSON.stringify(spatial.slice(start,start+2000))]);
await db.exec('COMMIT');
async function query(params, route = 'operations') {
  const { filters, sql, values } = dashboardQuery(route, params);
  const result = await db.query(sql, values);
  return { ...result.rows[0].payload, filters, precision:'aggregated_1km_cells', timezone:'America/Los_Angeles' };
}
const reports=[];
const comparisonReports=[];
const homeReports=[];
for (const id of ['', '2006','1003','1002','4021']) {
  const data = await query(new URLSearchParams({provider_id:id}));
  const comparison = data.demand_comparison;
  const { home_activity: home } = await query(new URLSearchParams({provider_id:id}), 'home-activity');
  assert.deepEqual(home, data.home_activity, 'Dedicated and legacy review responses must agree');
  assert.equal(home.quality.records,home.quality.classified+home.quality.no_home_evidence+home.quality.unresolved_endpoints);
  assert.equal(home.origin_total,home.quality.classified);
  assert.equal(home.destination_total,home.quality.classified);
  assert.ok(!/client_id|source_row|home_key|address|location_key/.test(JSON.stringify(home)));
  homeReports.push({provider:id||'all',...home.quality,home_geocoded:home.origin_geocoded,activity_geocoded:home.destination_geocoded,cells:home.cells.length});
  for (const c of comparison.coverage) {
    const source = Object.keys(names).find(s => names[s][0] === c.provider_id);
    const records = rows.filter(r => r.source === source);
    if (id) assert.equal(records.length,comparison.origin_total);
    assert.ok(c.months > 0);
  }
  assert.equal(comparison.origin_total,data.summary.records);
  assert.equal(comparison.destination_total,data.summary.records);
  if (id) {
    const source = Object.keys(names).find(s => String(names[s][0]) === id);
    const selected = rows.filter(r => r.source === source);
    for (const city of comparison.cities) {
      for (const [kind,key] of [['origin','origin_total'],['destination','destination_total']]) {
        assert.equal(city[key],selected.filter(r=>r[kind+'_city']===city.city && r[kind+'_lat']===city.lat && r[kind+'_lng']===city.lng).length,'City counts must match source endpoint fields');
      }
    }
    assert.ok(Math.abs(comparison.origins-data.summary.records/comparison.coverage[0].months)<1e-6);
    const other = await query(new URLSearchParams({provider_id:id,mode:'destinations'}));
    assert.deepEqual(other.demand_comparison,comparison,'Mode must not change comparison inputs or shared scale');
  }
  comparisonReports.push({provider:id||'all',coverage:comparison.coverage,comparison_cells:comparison.cells.length,comparable_cells:comparison.cells.filter(c=>c.comparable).length,
    origin_monthly:comparison.origins,destination_monthly:comparison.destinations,
    largest_city_differences:[...comparison.cities].sort((a,b)=>Math.abs(b.origins-b.destinations)-Math.abs(a.origins-a.destinations)).slice(0,3)});
  reports.push({provider:id||'all',records:data.summary.records,spatial:data.spatial_analysis.cells.length,
    geocoded:data.spatial_analysis.geocoded_events,displayed:data.spatial_analysis.displayed_events,
    departure:data.record_analysis.departure.n,travel:data.record_analysis.travel.n,pairs:data.paired_analysis.selected_pairs});
  if (data.record_analysis.daily.reduce((a,b)=>a+b.count,0)!==data.summary.records) throw new Error('Daily count reconciliation failed');
  if (data.record_analysis.statuses.reduce((a,b)=>a+b.count,0)!==data.summary.records) throw new Error('Status count reconciliation failed');
  if (data.spatial_analysis.cells.some(c=>c.count<20 || c.count%10!==0)) throw new Error('Unsafe spatial counts');
  const serialized = JSON.stringify(data.spatial_analysis);
  if (/location_key|source_row|address|client_id/.test(serialized)) throw new Error('Private fields leaked');
}
await fs.writeFile(path.join(output,'home-activity-verification.json'),JSON.stringify(homeReports,null,2));
console.log(JSON.stringify(homeReports));
const sparse=await query(new URLSearchParams({provider_id:'4021',hour_from:'8',hour_to:'9'}));
if(sparse.summary.records!==0 || sparse.spatial_analysis.cells.length) throw new Error('Missing times must not enter hourly filters');
const empty=await query(new URLSearchParams({date_from:'2030-01-01'}));
if(empty.summary.records!==0 || empty.record_analysis.daily.length) throw new Error('Empty selection failed');
await fs.writeFile(path.join(output,'verification.json'),JSON.stringify(reports,null,2));
await fs.writeFile(path.join(output,'monthly-verification.json'),JSON.stringify(comparisonReports,null,2));
console.log(JSON.stringify(reports));
if (args.includes('--verify-only')) { await db.close(); process.exit(0); }
const server=http.createServer(async(req,res)=>{
  if (req.headers.origin && !['http://localhost:43111','http://127.0.0.1:43111'].includes(req.headers.origin)) {res.writeHead(403).end();return;}
  res.setHeader('Access-Control-Allow-Origin',req.headers.origin||'http://127.0.0.1:43111');
  res.setHeader('Cache-Control','no-store');
  const url=new URL(req.url,'http://127.0.0.1:43112');
  if(req.method!=='GET'||!['/operations','/home-activity'].includes(url.pathname)){res.writeHead(404).end();return;}
  try { const data=await query(url.searchParams, url.pathname.slice(1));res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data)); }
  catch {res.writeHead(400).end(JSON.stringify({error:'Invalid preview request'}));}
});
server.listen(43112,'127.0.0.1',()=>console.log('Private operations preview ready on http://127.0.0.1:43112'));
