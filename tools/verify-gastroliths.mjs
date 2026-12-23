import {readFileSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
function area(p){return p.reduce((s,[x,y],i)=>{let [a,b]=p[(i+1)%p.length];return s+x*b-y*a},0)/2}

function simplify(p,t){if(p.length<=4)return p;let j=1;for(let i=2;i<p.length;i++)if((p[i][0]-p[0][0])**2+(p[i][1]-p[0][1])**2>(p[j][0]-p[0][0])**2+(p[j][1]-p[0][1])**2)j=i;function dp(a){let keep=new Set([0,a.length-1]),stack=[[0,a.length-1]];while(stack.length){let [l,r]=stack.pop(),[x,y]=a[l],[u,v]=a[r],dx=u-x,dy=v-y,len=dx*dx+dy*dy,best=t*t,k=-1;for(let i=l+1;i<r;i++){let [m,n]=a[i],f=len?Math.max(0,Math.min(1,((m-x)*dx+(n-y)*dy)/len)):0,d=(m-x-f*dx)**2+(n-y-f*dy)**2;if(d>best){best=d;k=i}}if(k>=0){keep.add(k);stack.push([l,k],[k,r])}}return a.filter((_,i)=>keep.has(i))}let q=dp(p.slice(0,j+1)).slice(0,-1).concat(dp(p.slice(j).concat([p[0]])).slice(0,-1));return q.length>=3&&area(q)*area(p)>0?q:p}

function intersects(a,b,c,d){const cross=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);return Math.max(a[0],b[0])>=Math.min(c[0],d[0])&&Math.max(c[0],d[0])>=Math.min(a[0],b[0])&&Math.max(a[1],b[1])>=Math.min(c[1],d[1])&&Math.max(c[1],d[1])>=Math.min(a[1],b[1])&&cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0}

function simple(r){for(let i=0;i<r.length;i++)for(let j=i+2;j<r.length;j++){if(i===0&&j===r.length-1)continue;if(intersects(r[i],r[(i+1)%r.length],r[j],r[(j+1)%r.length]))return false}return true}

function inside(r,p){let v=false;for(let i=0;i<r.length;i++){let [a,b]=r[i],[c,d]=r[(i+1)%r.length];if((b>p[1])!==(d>p[1])&&p[0]<(c-a)*(p[1]-b)/(d-b)+a)v=!v}return v}

function touch(a,b){for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++)if(intersects(a[i],a[(i+1)%a.length],b[j],b[(j+1)%b.length]))return true;return false}

function valid(p){if(!p.every(simple))return false;for(let i=1;i<p.length;i++){if(!inside(p[0],p[i][0])||touch(p[0],p[i]))return false;for(let j=1;j<i;j++)if(touch(p[i],p[j])||inside(p[i],p[j][0])||inside(p[j],p[i][0]))return false}return true}

function render(polys,t,min){return polys.filter(p=>p.reduce((s,r)=>s+area(r),0)>=min).map(p=>{let kept=p.filter((r,i)=>i===0||Math.abs(area(r))>=min);for(let e=t;e>=0.5;e/=2){let q=kept.map(r=>simplify(r,e));if(valid(q))return q}return kept})}
const root = new URL("../packages/data/gastroliths/",import.meta.url);
const grid = JSON.parse(readFileSync(new URL("grid.json",root),"utf8"));
const exact = JSON.parse(execFileSync(process.env.PYTHON || "python3",["tools/verify-gastroliths.py"],{encoding:"utf8",maxBuffer:32*1024*1024}));
const expected = {origin:grid.origin,cellSize:grid.cellSize,size:grid.size,tolerance:500,minimumArea:202500,polygons:render(exact,5/1.5,9)};
const path = new URL("polygons.json",root);
if(process.argv.includes("--write")) writeFileSync(path,JSON.stringify(expected)+"\n");
else assert.deepEqual(JSON.parse(readFileSync(path,"utf8")),expected);
console.log("Verified source grid and simplified polygons");
