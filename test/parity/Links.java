import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.*;import org.openlca.core.matrix.linking.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.core.results.agroups.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Builds the same supply chains and analysis groups as links.mjs with olca-core.
public class Links{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);var out=new ArrayList<String>();
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("links.zip").toFile())){
      new JsonImport(zip,db).run();
      var names=new HashMap<Long,String>();var inner=new HashMap<Long,Integer>();
      for(var p:new ProcessDao(db).getAll()){names.put(p.id,p.refId);for(var e:p.exchanges)inner.put(e.id,e.internalId);}
      var modes=new LinkedHashMap<String,ProviderLinking>();modes.put("PREFER",ProviderLinking.PREFER_DEFAULTS);modes.put("ONLY",ProviderLinking.ONLY_DEFAULTS);modes.put("IGNORE",ProviderLinking.IGNORE_DEFAULTS);
      for(var mode:modes.entrySet())for(var type:List.of("UNIT_PROCESS","LCI_RESULT"))for(var cut:List.of("0","0.02","0.1"))for(var root:List.of("u0","u5")){
        var config=new LinkingConfig().providerLinking(mode.getValue()).preferredType(type.equals("LCI_RESULT")?LinkingConfig.PreferredType.SYSTEM_PROCESS:LinkingConfig.PreferredType.UNIT_PROCESS).cutoff(Double.parseDouble(cut));
        var sys=new ProductSystemBuilder(db,config).build(db.get(org.openlca.core.model.Process.class,root));
        for(var l:sys.processLinks)out.add("link\t"+mode.getKey()+" "+type+" "+cut+" "+root+"\t"+names.get(l.processId)+"\t"+inner.get(l.exchangeId)+"\t"+names.get(l.providerId));
      }
      for(var sys:new ProductSystemDao(db).getAll()){
        if(sys.analysisGroups.isEmpty())continue;
        var r=new SystemCalculator(db).withSolver(new JavaSolver()).calculate(CalculationSetup.of(sys).withImpactMethod(db.get(ImpactMethod.class,"m")));
        for(var i:r.impactIndex())for(var g:AnalysisGroupResult.of(sys,r).getResultsOf(i).entrySet())out.add("group\t"+sys.refId+"\t"+g.getKey()+"\t"+g.getValue());
      }
      Files.write(dir.resolve("links-theirs.tsv"),out);
    }
  }
}
