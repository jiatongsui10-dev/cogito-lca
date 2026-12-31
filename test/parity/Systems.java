import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Calculates the systems written by systems.mjs with olca-core and writes every impact and flow to theirs.tsv. check.mjs compares them.
public class Systems{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);var methods=Map.of("DEFAULT",AllocationMethod.USE_DEFAULT,"NONE",AllocationMethod.NONE,"PHYSICAL",AllocationMethod.PHYSICAL,"ECONOMIC",AllocationMethod.ECONOMIC,"CAUSAL",AllocationMethod.CAUSAL);
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();
      var done=new HashSet<String>();var out=new ArrayList<String>();
      for(var line:Files.readAllLines(dir.resolve("ours.tsv"))){
        var f=line.split("\t");var key=f[0]+"\t"+f[1]+"\t"+f[2];if(!done.add(key))continue;
        var sys=db.get(ProductSystem.class,f[0]);
        var setup=CalculationSetup.of(sys).withImpactMethod(db.get(ImpactMethod.class,a.length>1?a[1]:"m")).withAllocation(methods.get(f[1])).withRegionalization(f[2].equals("true"));
        if(!sys.parameterSets.isEmpty())setup.withParameters(sys.parameterSets.get(0).parameters);
        var x=new SystemCalculator(db).withSolver(new JavaSolver()).calculate(setup);var flows=new TreeMap<String,Double>();
        for(var v:x.getTotalImpacts())out.add(key+"\timpact\t"+v.impact().refId+"\t"+v.value());
        for(var v:x.getTotalFlows())if(!v.enviFlow().isVirtual())flows.merge(v.enviFlow().flow().refId,v.enviFlow().isInput()?-v.value():v.value(),Double::sum);
        flows.forEach((id,v)->out.add(key+"\tflow\t"+id+"\t"+v));
      }
      Files.write(dir.resolve("theirs.tsv"),out);
    }
  }
}
