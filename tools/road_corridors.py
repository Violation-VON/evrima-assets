"""Trace and classify dry dirt corridors outside authored spline footprints."""
import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from gateway_lines import reduce_line


def dry_parts(line, mask, origin, step):
    """Split at water cells after simplification and endpoint adjustments."""
    line=np.rint(line)
    current=[]
    for a,b in zip(line,line[1:]):
        if np.array_equal(a,b):
            continue
        start,end=(np.array([a,b])-origin)/step+0.5
        cuts=[0.,1.]
        for u,v in zip(start,end):
            if u!=v:
                boundaries=np.arange(np.floor(min(u,v))+1,max(u,v))
                cuts.extend((boundaries-u)/(v-u))
        cuts=np.unique(cuts)
        mid=(cuts[:-1]+cuts[1:])/2
        x,y=np.floor(start+mid[:,None]*(end-start)).astype(int).T
        wet=mask[y,x]!=0
        # Include centimetre-rounded vertices on the water side of a cell edge.
        for point,k in ((start,0),(end,-1)):
            ix,iy=np.floor(point).astype(int)
            if mask[iy,ix]:
                wet[k]=True
        bounds=np.flatnonzero(np.r_[True,wet[1:]!=wet[:-1],True])
        inset=2/np.linalg.norm(b-a)
        for i,j in zip(bounds,bounds[1:]):
            if wet[i]:
                if len(current)>1:
                    yield np.array(current)
                current=[]
                continue
            lo=cuts[i]+(inset if i else 0)
            hi=cuts[j]-(inset if j<len(wet) else 0)
            if hi<=lo:
                continue
            if not current:
                current.append(a+lo*(b-a))
            current.append(a+hi*(b-a))
    if len(current)>1:
        yield np.array(current)

def thin(mask):
    # Zhang-Suen thinning on the active boundary.
    y,x=np.where(mask)
    lookup=[]
    for phase in (0,1):
        table=np.arange(256)
        p=[(table>>i)&1 for i in range(8)]
        transitions=sum((1-a)*b for a,b in zip(p,p[1:]+p[:1]))
        a,b,c,d=p[::2]
        guard=(a*b*c+b*c*d) if phase==0 else (a*b*d+a*c*d)
        lookup.append((transitions==1)&(sum(p)>=2)&(sum(p)<=6)&(guard==0))
    offsets=[(-1,0),(-1,1),(0,1),(1,1),(1,0),(1,-1),(0,-1),(-1,-1)]
    while True:
        before=len(x)
        for table in lookup:
            code=sum(mask[y+i,x+j].astype(np.uint8)<<k for k,(i,j) in enumerate(offsets))
            remove=table[code]
            mask[y[remove],x[remove]]=False
            x,y=x[~remove],y[~remove]
        if len(x)==before:
            return y,x

def corridors(data, network, landscape_lines, mask_water):
    grid,origin,step,names=data
    wet=mask_water!=0
    submerged=wet[:-1,:-1] | wet[1:,:-1] | wet[:-1,1:] | wet[1:,1:]
    mask=(grid==list(names).index("PM_Dirt")) & ~submerged
    mask[[0,-1],:]=False
    mask[:,[0,-1]]=False
    mask=nd.binary_opening(nd.binary_closing(mask,iterations=1),iterations=1)
    # Fill small islands inside corridors before thinning to avoid parallel loops.
    labels,count=nd.label(~mask)
    mask |= np.bincount(labels.ravel())[labels]<80
    del labels
    mask &= ~submerged
    width=nd.distance_transform_cdt(mask,metric="chessboard")
    wide=nd.binary_erosion(mask,iterations=10)
    mask &= ~nd.binary_dilation(wide,iterations=10)
    y,x=thin(mask)
    xy=np.column_stack([x,y])
    points=origin+(xy+0.5)*step
    known=[]
    ends=[]
    for group in (network, landscape_lines):
        for feature in group:
            line=np.array(feature["coordinates"])
            if feature["type"]=="tunnel":
                ends.extend(line[[0,-1]])
                known.extend(line[[0,-1]])
                continue
            if group is network:ends.extend(line[[0,-1]])
            for a,b in zip(line,line[1:]):
                known.extend(np.linspace(a,b,1+int(np.linalg.norm(a-b)/step[0]),endpoint=False))
        if group is network:verified=cKDTree(known)
    end_tree=cKDTree(ends)
    tree=cKDTree(known)
    keep=tree.query(points)[0]>900
    xy,points=xy[keep],points[keep]
    index={tuple(p):i for i,p in enumerate(xy)}
    graph=[[] for p in points]
    for i,(x,y) in enumerate(xy):
        for dx,dy in [(1,0),(0,1),(1,1),(1,-1)]:
            j=index.get((x+dx,y+dy))
            if j is None or (dx and dy and ((x+dx,y) in index or (x,y+dy) in index)):
                continue
            graph[i].append(j)
            graph[j].append(i)
    # Break local skeleton cycles at their narrowest link. Keep larger circuits.
    parent=list(range(len(graph)))
    def root(i):
        while parent[i]!=i:
            parent[i]=parent[parent[i]]
            i=parent[i]
        return i
    w=width[xy[:,1],xy[:,0]]
    links=sorted((min(w[i],w[j]),i,j) for i,g in enumerate(graph) for j in g if j>i)
    graph=[[] for p in points]
    for _,i,j in reversed(links):
        a,b=root(i),root(j)
        if a==b:
            seen={i}
            frontier={i}
            for _ in range(100):
                frontier={n for k in frontier for n in graph[k]}-seen
                seen.update(frontier)
                if j in seen:break
            if j in seen:continue
        parent[a]=b
        graph[i].append(j)
        graph[j].append(i)
    # Repeatedly remove short dead ends, preserving links between junctions.
    changed=True
    while changed:
        changed=False
        for i in range(len(graph)):
            if len(graph[i])!=1:continue
            chain=[i]
            a,b=i,graph[i][0]
            while len(graph[b])==2 and len(chain)<32:
                chain.append(b)
                a,b=b,next(k for k in graph[b] if k!=a)
            if len(graph[b])>=3 and len(chain)<32:
                graph[b].remove(a)
                for k in chain:graph[k].clear()
                changed=True
    # Connect facing tips across short breaks with dirt support.
    tips=[i for i,g in enumerate(graph) if len(g)==1]
    def outward(i):
        a,b=i,graph[i][0]
        for _ in range(10):
            if len(graph[b])!=2:break
            a,b=b,next(k for k in graph[b] if k!=a)
        v=points[i]-points[b]
        return v/max(np.linalg.norm(v),1)
    pairs=[]
    for a,b in cKDTree(points[tips]).query_pairs(5000):
        i,j=tips[a],tips[b]
        v=points[j]-points[i]
        length=np.linalg.norm(v)
        alignment=min(outward(i)@v,-outward(j)@v)/length
        if alignment<0.2:continue
        samples=np.linspace(points[i],points[j],20)
        x,y=np.floor((samples-origin)/step).astype(int).T
        if submerged[y,x].any():continue
        support=np.mean(grid[y,x]==list(names).index("PM_Dirt"))
        # Highly aligned painted corridors can fade out completely at a seam.
        if length>900 and support<0.6 and (length>3200 or alignment<0.55):continue
        if tree.query(samples)[0].min()<700:continue
        pairs.append((length,i,j))
    for _,i,j in sorted(pairs):
        if len(graph[i])==len(graph[j])==1:
            graph[i].append(j)
            graph[j].append(i)
    valid=set()
    seen=set()
    for i,adj in enumerate(graph):
        if not adj or i in seen:continue
        stack=[i]
        component=[]
        while stack:
            k=stack.pop()
            if k in seen:continue
            seen.add(k)
            component.append(k)
            stack.extend(graph[k])
        tips=[k for k in component if len(graph[k])==1]
        if len(component)<12 or not tips:continue
        terminal=points[tips]
        near=verified.query(terminal)[0]<=1600
        reach=np.max(np.linalg.norm(terminal[:,None]-terminal,axis=2))
        if reach < (9000 if sum(near)>=2 else 15000):continue
        idx=xy[component]
        if np.mean(width[idx[:,1],idx[:,0]])<(1.2 if near.any() else 1.35):continue
        valid.update(component)
    sections=[]
    used=set()
    for i in sorted(range(len(graph)),key=lambda i:len(graph[i])==2):
        if i not in valid:continue
        for j in graph[i]:
            if (i,j) in used:continue
            chain=[i]
            a,b=i,j
            while (a,b) not in used:
                chain.append(b)
                used.update(((a,b),(b,a)))
                if len(graph[b])!=2:break
                a,b=b,next(k for k in graph[b] if k!=a)
            p=points[chain]
            from scipy.ndimage import gaussian_filter1d
            smooth=gaussian_filter1d(p,1.5,axis=0,mode="nearest")
            smooth[[0,-1]]=p[[0,-1]]
            cells=xy[chain]
            breadth=np.median(width[cells[:,1],cells[:,0]]*2-1)*step[0]
            linked=end_tree.query(p[[0,-1]])[0].min()<=2000
            line=reduce_line(smooth,175)
            for endpoint in (0,-1):
                tip=chain[endpoint]
                if len(graph[tip])!=1:continue
                d,k=verified.query(p[endpoint])
                if d<=2300 and outward(tip)@(known[k]-p[endpoint])>0.35*d:
                    line=np.vstack((known[k],line) if endpoint==0 else (line,known[k]))
            sections.append((line,breadth,linked))
    raw_width=nd.distance_transform_cdt(grid==list(names).index("PM_Dirt"),metric="chessboard")
    features=[]
    for layer,line in classify(list(junctions(sections, network)),raw_width,origin,step,network,mask_water):
        for part in dry_parts(line, mask_water, origin, step):
            if not np.array_equal(part,np.rint(line)) and np.linalg.norm(part[-1]-part[0])<10000:
                continue
            features.append((layer,part))
    yield from features
    yield from recover(features,grid==list(names).index("PM_Dirt"),raw_width,origin,step,network,mask_water)

def junctions(sections, network):
    # Prefer the end of a native road over a second line beside its approach.
    roads=[np.array(f["coordinates"]) for f in network if f["type"]=="road"]
    ends=[p for road in roads for p in (road,road[::-1])]
    sampled=[np.concatenate([np.linspace(a,b,2+int(np.linalg.norm(b-a)/150)) for a,b in zip(p,p[1:])]) for p in roads]
    tree=cKDTree(np.concatenate(sampled))
    owner=np.repeat(np.arange(len(roads)),[len(p) for p in sampled])
    lines=[]
    for line,breadth,linked in sections:
        for side in (1,-1):
            line=line[::side]
            distance,k=tree.query(line[0])
            if distance<150:
                road=owner[k]
                for native in ends[2*road:2*road+2]:
                    if np.linalg.norm(native[0]-line[0])<600:
                        line[0]=native[0]
                        linked=True
                        break
                    d=np.linalg.norm(line-native[0],axis=1)
                    j=d.argmin()
                    if not 1<j<len(line)-2 or d[j]>2200:continue
                    delta=line[j]-line[0]
                    axis=native[0]-native[1]
                    if delta@axis<0.8*np.linalg.norm(delta)*np.linalg.norm(axis):continue
                    offset,idx=tree.query(line[:j+1])
                    if np.all(owner[idx]==road) and offset.max()<4000:
                        line=np.vstack((native[0],line[j+1:]))
                        linked=True
                        break
            line=line[::side]
        lines.append((line,breadth,linked))

    # Split intersecting surface corridors at the same coordinate on both lines.
    segments=[(i,j,a,b) for i,(p,_,_) in enumerate(lines) for j,(a,b) in enumerate(zip(p,p[1:]))]
    start=np.array([a for _,_,a,b in segments])
    end=np.array([b for _,_,a,b in segments])
    lo,hi=np.minimum(start,end),np.maximum(start,end)
    cuts={}
    def cross(a,b):
        return a[0]*b[1]-a[1]*b[0]
    for k,(i,j,a,b) in enumerate(segments):
        for h in np.flatnonzero(((lo[:k]<=hi[k]) & (hi[:k]>=lo[k])).all(axis=1)):
            m,n,c,d=segments[h]
            if i==m:continue
            det=cross(b-a,d-c)
            if not det:continue
            t=cross(c-a,d-c)/det
            u=cross(c-a,b-a)/det
            if 0<t<1 and 0<u<1:
                point=a+t*(b-a)
                cuts.setdefault(i,[]).append((j+t,point))
                cuts.setdefault(m,[]).append((n+u,point))
    for i,(p,width,linked) in enumerate(lines):
        last=0
        first=p[0]
        for at,point in sorted(cuts.get(i,[]),key=lambda item:item[0])+[(len(p)-1,p[-1])]:
            part=np.vstack((first,p[int(last)+1:int(np.ceil(at))],point))
            if np.linalg.norm(point-first)>1:
                yield part,width,linked
            last,first=at,point

def close_seams(routes, network, mask_water, origin, step):
    # Compare headings back from faded ends. Protect existing junctions and native contacts.
    from collections import Counter
    counts=Counter(tuple(v) for p,*_ in routes for v in p)
    native=[]
    for f in network:
        p=np.array(f["coordinates"])
        native.extend(p[[0,-1]])
    endpoints=cKDTree(native)
    tips=[]
    for i,(p,*_) in enumerate(routes):
        for side in (1,-1):
            q=p[::side]
            if counts[tuple(q[0])]>1:continue
            d,k=endpoints.query(q[0])
            if d<600:
                q[0]=native[k]
                continue
            delta=q[0]-q
            dist=np.linalg.norm(delta,axis=1)
            j=np.argmax(dist>=6000) or np.argmax(dist)
            tips.append((i,side,delta[j]/max(dist[j],1)))
    pairs=[]
    for h,(i,a,u) in enumerate(tips):
        for j,b,v in tips[:h]:
            if i==j or u@v>-.7:continue
            p,q=routes[i][0][::a],routes[j][0][::b]
            gap=q[0]-p[0]
            d=np.linalg.norm(gap)
            if d>3000 or min(gap@u,-gap@v)<-0.65*d:continue
            pairs.append((d,i,a,j,b))
    used=set()
    for _,i,a,j,b in sorted(pairs):
        if (i,a) in used or (j,b) in used:continue
        p,q=routes[i][0][::a],routes[j][0][::b]
        if len(p)<3 or len(q)<3:continue
        p[0]=q[0]=(p[0]+q[0])/2
        used.update(((i,a),(j,b)))


    # Close short dry gaps from dangling tips to interior vertices of another route.
    vertices=np.vstack([p for p,*_ in routes])
    index=cKDTree(vertices)
    owners=np.repeat(np.arange(len(routes)),[len(p) for p,*_ in routes])
    for i,(p,*_) in enumerate(routes):
        for side in (1,-1):
            q=p[::side]
            if counts[tuple(q[0])]!=1 or endpoints.query(q[0])[0]<600:continue
            options=[(np.linalg.norm(vertices[j]-q[0]),j) for j in index.query_ball_point(q[0],900)
                     if owners[j]!=i and tuple(vertices[j]) not in (tuple(routes[owners[j]][0][0]),tuple(routes[owners[j]][0][-1]))]
            if not options:continue
            distance,j=min(options)
            target=vertices[j]
            if distance<1:continue
            link=np.vstack((q[0],target))
            if any(np.array_equal(part,np.rint(link)) for part in dry_parts(link, mask_water, origin, step)):
                q[0]=target

def approaches(routes, width, origin, step, network, mask_water):
    """Trace dirt towards bridge ends and across the ground beneath decks."""
    native=network
    bridges=[np.array(f["coordinates"]) for f in native if f["type"]=="bridge"]
    ends=[(q[0],q[1]-q[0]) for f in native if f["type"]=="road"
          for p in [np.array(f["coordinates"])] for q in (p,p[::-1])]
    def unit(v):
        return v/max(np.linalg.norm(v),1)
    def sample(points):
        x,y=np.floor((points-origin)/step).astype(int).T
        return width[np.clip(y,0,width.shape[0]-1),np.clip(x,0,width.shape[1]-1)]
    continuations=set()
    for i,(p,reach,linked,variation,median) in enumerate(routes):
        for side in (1,-1):
            q=p[::side]
            delta=q[0]-q
            dist=np.linalg.norm(delta,axis=1)
            direction=unit(delta[np.argmax(dist>=2500) or np.argmax(dist)])
            if any(np.linalg.norm(q[0]-a)<150 and direction@unit(v)>.35 for a,v in ends):
                if variation<.35 and median>=2 and reach>=18000:
                    continuations.add(i)
            for bridge in bridges:
                a,b=sorted(bridge,key=lambda t:np.linalg.norm(q[0]-t))
                gap=a-q[0]
                distance=np.linalg.norm(gap)
                axis=unit(b-a)
                if 150<distance<=12000 and axis@unit(gap)>.75 and direction@unit(gap)>.25:
                    link=np.linspace(q[0],a,1+int(distance/100))
                    if np.mean(sample(link)>0)>=.95 and any(np.array_equal(seg,np.rint(link[[0,-1]])) for seg in dry_parts(link[[0,-1]], mask_water, origin, step)):
                        p=np.vstack((a,q))[::side]
                        linked=True
                        break
                # A perpendicular approach at mid-span belongs to ground level.
                if abs(axis@direction)>.45 or distance<1200:continue
                if np.linalg.norm(q[0]-a-axis*((q[0]-a)@axis))>150 or (q[0]-a)@(q[0]-b)>=0:continue
                normal=np.array([-direction[1],direction[0]])
                offsets=np.arange(-600,601,150)
                track=[]
                missing=0
                for d in np.arange(450,18001,300):
                    strip=q[0]+direction*d+normal*offsets[:,None]
                    occupied=sample(strip)>0
                    if not occupied.any():
                        missing+=1
                        if missing>=3:break
                        continue
                    missing=0
                    track.append(strip[occupied].mean(axis=0))
                if len(track)>=10:
                    line=np.vstack((q[0],track))
                    line[1:-1]=nd.gaussian_filter1d(line,1.5,axis=0)[1:-1]
                    p=np.vstack((reduce_line(line,175)[:0:-1],q[1:]))[::side]
                break
        routes[i]=(p,np.linalg.norm(p[-1]-p[0]),linked,variation,median)

    return continuations

def classify(sections, width, origin, step, network, mask_water):
    from collections import defaultdict
    nodes=defaultdict(list)
    lengths=[]
    for i,(p,_,_) in enumerate(sections):
        lengths.append(np.linalg.norm(np.diff(p,axis=0),axis=1).sum())
        for line in (p,p[::-1]):
            delta=line-line[0]
            dist=np.linalg.norm(delta,axis=1)
            k=np.argmax(dist>=4000) or np.argmax(dist)
            nodes[tuple(line[0])].append((i,delta[k]/max(dist[k],1)))

    # Trace the best through route at each fork. Preserve the junction vertex.
    pairing={}
    for point,arms in nodes.items():
        options=[]
        for i,u in arms:
            for j,v in arms:
                if i>=j or u@v>-.35:continue
                score=-u@v+0.2*min(lengths[i],lengths[j],50000)/50000
                options.append((score,i,j))
        for _,i,j in sorted(options,reverse=True):
            if (i,point) not in pairing and (j,point) not in pairing:
                pairing[i,point]=j
                pairing[j,point]=i

    routes=[]
    near_water=nd.maximum_filter(mask_water,size=17)>0
    used=set()
    starts=[(i,p) for p,arms in nodes.items() for i,_ in arms]
    for i,start in sorted(starts,key=lambda key:key in pairing):
        if i in used:continue
        parts=[]
        linked=False
        while i is not None and i not in used:
            used.add(i)
            p,_,near=sections[i]
            linked |= near
            if tuple(p[0])!=start:p=p[::-1]
            parts.append(p if not parts else p[1:])
            start=tuple(p[-1])
            i=pairing.get((i,start))
        p=np.vstack(parts)
        a,b=map(tuple,p[[0,-1]])
        reach=np.linalg.norm(p[-1]-p[0])
        samples=np.concatenate([np.linspace(u,v,1+int(np.linalg.norm(v-u)/step[0]),endpoint=False)
                                for u,v in zip(p,p[1:])])
        x,y=np.floor((samples-origin)/step).astype(int).T
        w=width[y,x]
        if np.mean(near_water[y,x])>.60:continue
        if not linked and np.mean(w==0)>.10 and np.mean(w>=4)>.10:continue
        variation=w.std()/max(w.mean(),1)
        attached=sum(len(nodes[t])>1 for t in (a,b))
        length=np.linalg.norm(np.diff(p,axis=0),axis=1).sum()
        # Straight corridors tolerate more variation where the surface fades.
        straight=reach>=0.85*length
        minimum=10000 if linked else 20000 if attached or straight else 30000
        if reach<minimum or variation>(0.62 if straight else 0.52):continue
        routes.append((p,reach,linked,variation,np.median(w)))
    close_seams(routes, network, mask_water, origin, step)
    continuations=approaches(routes,width,origin,step,network,mask_water)
    anchors=set()
    promoted=set()
    for i,(p,reach,linked,variation,median) in enumerate(routes):
        if variation>0.5:continue
        if i in continuations or (reach>=65000 and median>=2) or (linked and reach>=30000 and median>=2):
            promoted.add(i)
            anchors.update(map(tuple,p))
    retained={tuple(v) for p,*_ in routes for v in p}
    edges={frozenset((tuple(a),tuple(b))) for p,*_ in routes for a,b in zip(p,p[1:])}
    # Recover short links cut from noisy branches only between surviving corridors.
    for p,_,_ in sections:
        if not all(tuple(v) in retained for v in p[[0,-1]]):continue
        if frozenset((tuple(p[0]),tuple(p[1]))) in edges:continue
        if np.linalg.norm(np.diff(p,axis=0),axis=1).sum()<=10000:
            routes.append((p,0,False,0,0))
    def propagate():
        # Resolve promotions in batches so input ordering cannot affect connectors.
        while True:
            additions=set()
            for i,(p,reach,linked,variation,median) in enumerate(routes):
                if i in promoted:continue
                contacts=sum(tuple(t) in anchors for t in p[[0,-1]])
                if (contacts==2 and variation<=0.55) or (contacts and linked and median>=2 and variation<=0.45) or (
                        contacts and reach>=40000 and median>=3 and variation<=0.3):
                    additions.add(i)
            if not additions:break
            promoted.update(additions)
            for i in additions:
                anchors.update(map(tuple,routes[i][0]))

    propagate()
    # Interior contacts with surveyed roads count as well as native endpoints.
    surface=cKDTree(np.vstack([np.linspace(a,b,2+int(np.linalg.norm(b-a)/150))
                              for f in network
                              if f["type"]=="road"
                              for a,b in zip(np.array(f["coordinates"]),np.array(f["coordinates"])[1:])]))
    for p,*_ in routes:
        for tip in p[[0,-1]]:
            if surface.query(tip)[0]<100:
                anchors.add(tuple(tip))
    propagate()
    for i,(p,*_) in enumerate(routes):
        yield ("road" if i in promoted else "path"), p




def longest_chain(points):
    # Two sweeps find a long geodesic without tracing every noisy branch.
    u,v=cKDTree(points).query_pairs(np.sqrt(2)+1e-6,output_type="ndarray").T
    edges=np.linalg.norm(points[u]-points[v],axis=1)
    graph=coo_matrix((edges,(u,v)),shape=(len(points),)*2).tocsr()
    start=dijkstra(graph,directed=False,indices=0).argmax()
    distances,parent=dijkstra(graph,directed=False,indices=start,return_predecessors=True)
    chain=[distances.argmax()]
    while chain[-1]!=start:
        chain.append(parent[chain[-1]])
    return points[chain],graph,chain


def recover(features,grid,raw_width,origin,step,network,mask_water):
    native=[np.array(f["coordinates"]) for f in network
            if f["type"]=="road"]
    routes=native+[line for _,line in features]
    samples=[]
    for i,line in enumerate(routes):
        for a,b in zip(line,line[1:]):
            pts=np.linspace(a,b,int(np.linalg.norm(b-a)/step[0])+2)
            samples.extend(pts)
    samples=np.asarray(samples)
    tree=cKDTree(samples)
    # Keep narrow corridors intact. Only suppress footprints actually exported.
    dry=nd.maximum_filter(mask_water,size=13)[:-1,:-1]==0
    mask=grid & dry
    mask[[0,-1],:]=False
    mask[:,[0,-1]]=False
    mask &= ~nd.binary_dilation(nd.binary_erosion(mask,iterations=12),iterations=12)
    y,x=thin(mask)
    keep=tree.query(origin+(np.column_stack((x,y))+.5)*step)[0]>750
    skeleton=np.zeros_like(mask)
    skeleton[y[keep],x[keep]]=True
    labels,count=nd.label(skeleton,np.ones((3,3)))
    sizes=np.bincount(labels.ravel())
    for i,bounds in enumerate(nd.find_objects(labels),1):
        if sizes[i]<85:continue
        y,x=np.where(labels[bounds]==i)
        pixels=np.column_stack((x+bounds[1].start,y+bounds[0].start))
        if max(np.ptp(pixels,axis=0))<45:continue
        chain,graph,indices=longest_chain(pixels)
        p=origin+(chain+.5)*step
        length=np.linalg.norm(np.diff(p,axis=0),axis=1).sum()
        reach=np.linalg.norm(p[-1]-p[0])
        gap,idx=tree.query(p[[0,-1]])
        attached=gap<1500
        ratio=len(chain)/len(pixels)
        if reach<.3*length or length<15000:continue
        if not attached.any() and (length<35000 or ratio<.7):continue
        if attached.sum()==1 and (length<20000 or (reach<18000 and length<35000) or ratio<.62):continue
        if ratio<.55:continue
        # Reject secondary traces that follow the same road closely.
        if np.mean(tree.query(p)[0]<3500)>.8:continue
        widths=raw_width[chain[:,1],chain[:,0]]
        if np.median(widths)>4 or np.mean(widths>=6)>.3:continue
        # Retain subsidiary arms when they reach a different point on the network.
        distance,previous,_=dijkstra(graph,directed=False,indices=indices,
                                     min_only=True,return_predecessors=True)
        side_links=[]
        all_points=origin+(pixels+.5)*step
        candidates=np.flatnonzero(distance>=10)
        contacts=list(samples[idx[attached]])
        for node in sorted(candidates,key=lambda k:-distance[k]):
            offset,target=tree.query(all_points[node])
            if offset>1050 or any(np.linalg.norm(samples[target]-q)<2000 for q in contacts):
                continue
            arm=[node]
            while distance[arm[-1]]>0:
                arm.append(previous[arm[-1]])
            if np.linalg.norm(pixels[node]-pixels[arm[-1]])<.8*distance[node]:
                continue
            branch=all_points[arm]
            branch[0]=samples[target]
            if not np.array_equal(next(dry_parts(branch, mask_water, origin, step),None),np.rint(branch)):
                continue
            contacts.append(samples[target])
            side_links.append((indices.index(arm[-1]),branch))
        smoothed=nd.gaussian_filter1d(p,1.3,axis=0,mode="nearest")
        splits=sorted({0,len(p)-1,*(k for k,_ in side_links)})
        line=np.vstack([reduce_line(smoothed[a:b+1],120)[:-1] for a,b in zip(splits,splits[1:])]+[smoothed[-1:]])
        for k in (0,-1):
            if attached[k]:
                line[k]=samples[idx[k]]
        road=np.median(widths)>=3 and reach>=30000 and attached.any()
        for part in dry_parts(line, mask_water, origin, step):
            if np.linalg.norm(part[-1]-part[0])<8000:continue
            yield ("road" if road else "path"), part
            for k,branch in side_links:
                if not (part==np.rint(smoothed[k])).all(axis=1).any():continue
                branch[-1]=smoothed[k]
                short=reduce_line(branch,120)
                if np.array_equal(next(dry_parts(short, mask_water, origin, step),None),np.rint(short)):
                    yield "path", short
