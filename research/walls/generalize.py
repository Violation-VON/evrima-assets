import numpy as np

def reduce_line(points, tolerance):
    points=np.asarray(points)
    keep={0,len(points)-1}
    todo=[(0,len(points)-1)]
    while todo:
        a,b=todo.pop()
        if b-a<2:continue
        v=points[b]-points[a]
        delta=points[a+1:b]-points[a]
        errors=np.linalg.norm(delta-np.clip(delta@v/max(v@v,1),0,1)[:,None]*v,axis=1)
        j=int(errors.argmax())
        if errors[j]>tolerance:
            k=a+1+j
            keep.add(k)
            todo.extend([(a,k),(k,b)])
    if len(keep)==2 and np.array_equal(points[0],points[-1]):
        return points
    return points[sorted(keep)]
