import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Calculates the systems written by systems.mjs with olca-core and compares every impact and every flow.
public class Systems{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);var methods=Map.of("DEFAULT",AllocationMethod.USE_DEFAULT,"NONE",AllocationMethod.NONE,"PHYSICAL",AllocationMethod.PHYSICAL,"ECONOMIC",AllocationMethod.ECONOMIC,"CAUSAL",AllocationMethod.CAUSAL);
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();
      var want=new HashMap<String,Map<String,Double>>();var worst=0d;int n=0,bad=0;
      var seen=new HashSet<String>();
      for(var line:Files.readAllLines(dir.resolve("ours.tsv"))){
        var f=line.split("\t");var key=f[0]+" "+f[1]+" "+f[2];
        var r=want.computeIfAbsent(key,k->{
          var sys=db.get(ProductSystem.class,f[0]);
          var setup=CalculationSetup.of(sys).withImpactMethod(db.get(ImpactMethod.class,"m")).withAllocation(methods.get(f[1])).withRegionalization(f[2].equals("true"));
          if(!sys.parameterSets.isEmpty())setup.withParameters(sys.parameterSets.get(0).parameters);
          var x=new SystemCalculator(db).withSolver(new JavaSolver()).calculate(setup);var m=new HashMap<String,Double>();
          for(var v:x.getTotalImpacts())m.put("impact "+v.impact().refId,v.value());
          for(var v:x.getTotalFlows())if(!v.enviFlow().isVirtual())m.merge("flow "+v.enviFlow().flow().refId,v.enviFlow().isInput()?-v.value():v.value(),Double::sum);
          return m;});
        var id=f[3]+" "+f[4];seen.add(key+id);
        double x=Double.parseDouble(f[5]),y=r.getOrDefault(id,0d),d=Math.abs(x-y)/Math.max(1e-9,Math.max(Math.abs(x),Math.abs(y)));n++;worst=Math.max(worst,d);
        if(d>1e-8){bad++;if(bad<15)System.out.println(key+" "+id+" openLCA="+y+" ours="+x);}
      }
      for(var e:want.entrySet())for(var v:e.getValue().entrySet())if(!seen.contains(e.getKey()+v.getKey())&&Math.abs(v.getValue())>1e-12){bad++;if(bad<15)System.out.println(e.getKey()+" only in openLCA: "+v);}
      System.out.println("compared "+n+" values, "+bad+" differ, largest relative difference "+worst);
      if(bad>0)System.exit(1);
    }
  }
}
