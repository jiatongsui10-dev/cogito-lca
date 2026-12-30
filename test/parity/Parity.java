import java.io.File;import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.*;import org.openlca.core.matrix.linking.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Runs GreenDelta's own olca-core on the same data and writes every total to theirs.tsv. check.mjs compares them.
public class Parity{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();
      var method=db.get(ImpactMethod.class,"demo-indicators");
      var systems=new HashMap<String,ProductSystem>();var done=new HashSet<String>();var out=new ArrayList<String>();
      for(var line:Files.readAllLines(dir.resolve("ours.tsv"))){
        var f=line.split("\t");if(!done.add(f[0]+f[1]))continue;
        var sys=systems.computeIfAbsent(f[0],id->new ProductSystemBuilder(db,new LinkingConfig().providerLinking(ProviderLinking.PREFER_DEFAULTS)).build(db.get(org.openlca.core.model.Process.class,id)));
        var e=sys.referenceProcess.quantitativeReference;
        var setup=CalculationSetup.of(sys).withAmount(e.amount).withUnit(e.unit).withFlowPropertyFactor(e.flowPropertyFactor).withImpactMethod(method)
          .withAllocation(f[1].equals("DEFAULT")?AllocationMethod.USE_DEFAULT:AllocationMethod.PHYSICAL);
        for(var v:new SystemCalculator(db).withSolver(new JavaSolver()).calculate(setup).getTotalImpacts())out.add(f[0]+"\t"+f[1]+"\timpact\t"+v.impact().refId+"\t"+v.value());
      }
      Files.write(dir.resolve("theirs.tsv"),out);
    }
  }
}
