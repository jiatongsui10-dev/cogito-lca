import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.math.data_quality.*;import org.openlca.core.matrix.*;import org.openlca.core.matrix.index.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.core.results.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Breaks the results of the systems written by "systems.mjs <folder> <seed> details" down with olca-core and writes theirs.tsv for check.mjs.
public class Details{
  static List<String> out=new ArrayList<>();static String key;
  static void add(String kind,String what,String id,double v){out.add(key+"\t"+kind+"\t"+what+"\t"+id+"\t"+v);}
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);var methods=Map.of("DEFAULT",AllocationMethod.USE_DEFAULT,"NONE",AllocationMethod.NONE);
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();var method=db.get(ImpactMethod.class,"m");
      for(int n=0;n<8;n++)for(var allocation:List.of("DEFAULT","NONE"))for(var regional:List.of(false,true)){
        var sys=db.get(ProductSystem.class,"s"+n);key=sys.refId+"\t"+allocation+"\t"+regional;
        var setup=CalculationSetup.of(sys).withImpactMethod(method).withAllocation(methods.get(allocation)).withRegionalization(regional).withCosts(true);
        if(!sys.parameterSets.isEmpty())setup.withParameters(sys.parameterSets.get(0).parameters);
        var r=new SystemCalculator(db).withSolver(new JavaSolver()).calculate(setup);
        add("cost","net","",r.getTotalCosts());
        for(var set:method.nwSets){
          var t=NwSetTable.of(db,set);var all=r.getTotalImpacts();
          if(t.hasNormalization())for(var v:t.normalize(all))add("nw",set.refId+" normalised",v.impact().refId,v.value());
          if(t.hasWeighting())for(var v:t.hasNormalization()?t.apply(all):t.weight(all))add("nw",set.refId+" weighted",v.impact().refId,v.value());
        }
        var places=new LocationResult(r,db);boolean nested=!r.subResults().isEmpty();
        for(var i:r.impactIndex())if(Set.of("k0","k1","k3").contains(i.refId)){
          for(var f:r.techIndex()){add("direct",i.refId,at(f),r.getDirectImpactOf(i,f));add("upstream",i.refId,at(f),r.getTotalImpactOf(i,f));}
          for(var c:places.getContributions(i))add("place",i.refId,c.item==null?"none":c.item.refId,c.amount);
          links(i.refId,Sankey.of(i,r.provider()).build());
        }
        EnviFlow air=null;double[][] sums=null;
        var flows=new LinkedHashMap<String,List<EnviFlow>>();for(var f:r.enviIndex())if(f.flow()!=null)flows.computeIfAbsent(f.flow().refId,k->new ArrayList<>()).add(f);
        var airs=flows.get("air0");
        if(airs!=null){
          for(var f:r.techIndex()){double d=0,u=0;for(var x:airs){d+=r.getDirectFlowOf(x,f);u+=r.getTotalFlowOf(x,f);}add("direct","air0",at(f),d);add("upstream","air0",at(f),u);}
          for(var c:places.getContributions(airs.get(0).flow()))add("place","air0",c.item==null?"none":c.item.refId,c.amount);
          if(!regional)links("air0",Sankey.of(airs.get(0),r.provider()).build());
        }
        for(var f:r.techIndex()){add("direct","cost",at(f),r.getDirectCostsOf(f));add("upstream","cost",at(f),r.getTotalCostsOf(f));}
        for(var c:places.getNetCostsContributions())add("place","cost",c.item==null?"none":c.item.refId,c.amount);
        if(!nested)for(var t:TagResult.allOf(r)){
          for(var i:r.impactIndex())if(Set.of("k0","k1","k3").contains(i.refId))add("tag",i.refId,t.tag(),t.impactResultOf(i).value());
          if(airs!=null){double v=0;for(var x:airs)v+=t.inventoryResultOf(x).value();add("tag","air0",t.tag(),v);}
          add("tag","cost",t.tag(),t.costs());
        }
        var q=DQResult.of(db,DQSetup.of(sys),r.provider());
        for(var i:r.impactIndex()){var v=q.get(i);if(v!=null)for(int k=0;k<v.length;k++)add("dq","impact "+k,i.refId,v[k]);}
        if(!regional)for(var f:r.enviIndex())if(!f.isVirtual()){var v=q.get(f);if(v!=null)for(int k=0;k<v.length;k++)add("dq","flow "+k,f.flow().refId,v[k]);}
      }
      Files.write(dir.resolve("theirs.tsv"),out);
    }
  }
  static String at(TechFlow f){return f.provider().refId+" "+f.flow().refId;}
  static <T> void links(String what,Sankey<T> s){
    var m=new TreeMap<String,Double>();
    s.traverse(node->{for(var p:node.providers)if(p.index!=node.index)m.merge(p.product.provider().refId+" "+node.product.provider().refId,p.total*s.getLinkShare(p,node),Double::sum);});
    m.forEach((k,v)->add("link",what,k,v));
  }
}
