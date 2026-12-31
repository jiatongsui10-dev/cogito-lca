import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.index.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Calculates the 100 models of hundred.mjs with olca-core and writes demand, scaling, inventory, impacts and direct contributions to theirs.tsv.
public class Hundred{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);var methods=Map.of("DEFAULT",AllocationMethod.USE_DEFAULT,"NONE",AllocationMethod.NONE,"PHYSICAL",AllocationMethod.PHYSICAL,"ECONOMIC",AllocationMethod.ECONOMIC,"CAUSAL",AllocationMethod.CAUSAL);
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();var out=new ArrayList<String>();
      for(var line:Files.readAllLines(dir.resolve("models.tsv"))){
        var f=line.split("\t");var sys=db.get(ProductSystem.class,f[0]);
        var setup=CalculationSetup.of(sys).withImpactMethod(db.get(ImpactMethod.class,f[1])).withAllocation(methods.get(f[2])).withRegionalization(f[3].equals("true"));
        if(!sys.parameterSets.isEmpty())setup.withParameters(sys.parameterSets.get(0).parameters);
        var r=new SystemCalculator(db).withSolver(new JavaSolver()).calculate(setup);
        out.add(f[0]+"\tdemand\t\t"+(r.demand().techFlow().isWaste()?-1:1)*r.demand().value());
        var s=r.provider().scalingVector();var tech=r.techIndex();
        for(int j=0;j<tech.size();j++){
          var t=tech.at(j);double one=r.provider().techValueOf(j,j);
          // openLCA nets a product that its own process uses; the gross amount is what the process makes.
          if(sys.processLinks.stream().anyMatch(l->l.processId==t.providerId()&&l.providerId==t.providerId())&&t.provider() instanceof org.openlca.core.model.descriptors.ProcessDescriptor d){
            var e=db.get(org.openlca.core.model.Process.class,d.refId).quantitativeReference;if(e.flow.refId.equals(t.flow().refId))one=e.amount*e.unit.conversionFactor/e.flow.getFactor(e.flowPropertyFactor.flowProperty).conversionFactor;
          }var at=t.provider().refId+" "+t.flow().refId;
          out.add(f[0]+"\tscaling\t"+at+"\t"+s[j]*Math.abs(one));
          for(var i:r.impactIndex())out.add(f[0]+"\tdirect\t"+i.refId+" "+at+"\t"+r.getDirectImpactOf(i,t));
        }
        for(var v:r.getTotalImpacts())out.add(f[0]+"\timpact\t"+v.impact().refId+"\t"+v.value());
        var flows=new TreeMap<String,Double>();
        for(var v:r.getTotalFlows())if(!v.enviFlow().isVirtual())flows.merge(v.enviFlow().flow().refId,v.enviFlow().isInput()?-v.value():v.value(),Double::sum);
        flows.forEach((id,v)->out.add(f[0]+"\tflow\t"+id+"\t"+v));
      }
      Files.write(dir.resolve("theirs.tsv"),out);
    }
  }
}
