import java.io.*;import java.nio.file.*;import java.util.*;import java.util.zip.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.*;import org.openlca.core.matrix.linking.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.core.model.Process;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
/// Writes the network of test/parity as .zolca, ecoSpold 1, ecoSpold 2 and ILCD with GreenDelta's own exporters,
/// reads each file back with openLCA and records openLCA's totals: <format>.tsv next to each file.
public class Formats{
  static Path dir;static File units;
  public static void main(String[] a)throws Exception{
    dir=Path.of(a[0]);units=new File(a[1]);
    var folder=dir.resolve("db");
    try(var db=new Derby(folder.toFile());var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();totals(db,"zolca");
      var processes=db.getAll(Process.class);var method=db.get(ImpactMethod.class,"demo-indicators");
      var one=Files.createDirectories(dir.resolve("es1"));
      try(var e=org.openlca.io.ecospold1.output.EcoSpold1Export.of(db,one.toFile()).create().orElseThrow()){for(var p:processes)e.export(p);e.export(method);}
      zip(one,dir.resolve("ecospold1.zip"));
      var two=Files.createDirectories(dir.resolve("es2"));
      var e2=new org.openlca.io.ecospold2.output.EcoSpold2Export(two.toFile(),db,db.getDescriptors(Process.class).stream().map(d->(org.openlca.core.model.descriptors.ProcessDescriptor)d).toList());
      for(var p:processes)if(p.documentation==null){p.documentation=new org.openlca.core.model.doc.ProcessDoc();db.update(p);}
      e2.run();zip(two,dir.resolve("ecospold2.zip"));
      try(var s=new org.openlca.ilcd.io.ZipStore(dir.resolve("ilcd.zip").toFile())){var e=new org.openlca.io.ilcd.output.Export(db,s);for(var p:processes)e.write(p);e.write(method);}
      var ds=db.getDescriptors(Process.class).stream().map(d->(org.openlca.core.model.descriptors.ProcessDescriptor)d).toList();
      var three=Files.createDirectories(dir.resolve("csv"));org.openlca.io.simapro.csv.output.SimaProExport.of(db,ds).writeTo(three.resolve("processes.csv").toFile());
      new org.openlca.io.simapro.csv.output.MethodWriter(db,three.resolve("methods.csv").toFile()).write(db.getDescriptors(ImpactMethod.class).stream().map(d->(org.openlca.core.model.descriptors.ImpactMethodDescriptor)d).toList());zip(three,dir.resolve("simapro.zip"));
      var four=Files.createDirectories(dir.resolve("xlsx"));org.openlca.io.xls.process.XlsProcessWriter.of(db).writeAllToFolder(ds,four.toFile());zip(four,dir.resolve("excel.zip"));
    }
    zip(folder,dir.resolve("sample.zolca"));
    try(var db=empty()){new org.openlca.io.simapro.csv.input.SimaProCsvImport(db,dir.resolve("csv/methods.csv").toFile(),dir.resolve("csv/processes.csv").toFile()).unrollWasteScenarios(true).run();totals(db,"simapro");}
    try(var db=empty()){
      var files=dir.resolve("xlsx").toFile().listFiles();Arrays.sort(files);org.openlca.io.xls.process.XlsProcessReader.of(db).syncAll(files);
      try(var zip=ZipStore.open(dir.resolve("data.zip").toFile())){var j=new JsonImport(zip,db);for(var id:zip.getRefIds(ModelType.IMPACT_METHOD))j.run(ModelType.IMPACT_METHOD,id);}
      totals(db,"excel");
    }
    try(var db=empty()){var i=new org.openlca.io.ecospold1.input.EcoSpold1Import(new org.openlca.io.ecospold1.input.ImportConfig(db));i.setFiles(new File[]{dir.resolve("ecospold1.zip").toFile()});i.run();totals(db,"ecospold1");}
    try(var db=empty()){
      var c=new org.openlca.io.ecospold2.input.ImportConfig(db);c.withParameters=false;c.withParameterFormulas=false;c.skipNullExchanges=true;
      var i=new org.openlca.io.ecospold2.input.EcoSpold2Import(c);i.setFiles(new File[]{dir.resolve("ecospold2.zip").toFile()});i.run();
      try(var zip=ZipStore.open(dir.resolve("data.zip").toFile())){var j=new JsonImport(zip,db);for(var id:zip.getRefIds(ModelType.IMPACT_METHOD))j.run(ModelType.IMPACT_METHOD,id);}
      totals(db,"ecospold2");
    }
    try(var db=empty();var s=new org.openlca.ilcd.io.ZipStore(dir.resolve("ilcd.zip").toFile())){org.openlca.io.ilcd.input.Import.of(s,db).withAllFlows(true).run();totals(db,"ilcd");}
  }
  static Derby empty()throws Exception{
    var db=Derby.createInMemory();var store=new MemStore();
    for(var e:com.google.gson.JsonParser.parseString(Files.readString(units.toPath())).getAsJsonArray()){var o=e.getAsJsonObject();store.put(o.get("@type").getAsString().equals("UnitGroup")?ModelType.UNIT_GROUP:ModelType.FLOW_PROPERTY,o);}
    new JsonImport(store,db).run();return db;
  }
  static void zip(Path from,Path to)throws IOException{
    try(var z=new ZipOutputStream(Files.newOutputStream(to));var s=Files.walk(from)){for(var f:s.filter(Files::isRegularFile).filter(f->!f.toString().endsWith(".lck")).toList()){z.putNextEntry(new ZipEntry(from.relativize(f).toString().replace('\\','/')));Files.copy(f,z);z.closeEntry();}}
  }
  static void totals(IDatabase db,String name)throws Exception{
    var out=new ArrayList<String>();var methods=db.getAll(ImpactMethod.class);
    for(var p:db.getAll(Process.class)){
      if(p.quantitativeReference==null)continue;var e=p.quantitativeReference;
      var sys=new ProductSystemBuilder(db,new LinkingConfig().providerLinking(ProviderLinking.PREFER_DEFAULTS)).build(p);
      for(var m:methods){
        var r=new SystemCalculator(db).withSolver(new JavaSolver()).calculate(CalculationSetup.of(sys).withAmount(e.amount).withUnit(e.unit).withFlowPropertyFactor(e.flowPropertyFactor).withImpactMethod(m).withAllocation(AllocationMethod.USE_DEFAULT));
        for(var v:r.getTotalImpacts())out.add(String.join("\t",p.refId,m.refId,v.impact().refId,""+v.value(),""+r.techIndex().size()));
      }
    }
    Files.write(dir.resolve(name+".tsv"),out);
    System.out.println(name+": "+db.getAll(Process.class).size()+" processes, "+db.getAll(Flow.class).size()+" flows, "+methods.size()+" methods, "+out.size()+" totals");
  }
}
