import java.nio.file.*;import java.util.zip.*;
import org.openlca.core.database.Derby;import org.openlca.core.library.*;import org.openlca.jsonld.ZipStore;import org.openlca.jsonld.input.JsonImport;
/// Makes an openLCA database that uses a library: Linked <library.zip> <model.zip> <empty folder> <result.zolca>
class Linked{
  public static void main(String[] a)throws Exception{
    var work=Path.of(a[2]);var dir=LibraryDir.of(work.resolve("libraries").toFile());var folder=work.resolve("db");
    try(var db=new Derby(folder.toFile());var store=ZipStore.open(Path.of(a[1]).toFile())){
      Mounter.of(db,Libraries.importFromFile(Path.of(a[0]).toFile(),dir)).run();new JsonImport(store,db).run();System.out.println("libraries: "+db.getLibraries());
    }
    try(var z=new ZipOutputStream(Files.newOutputStream(Path.of(a[3])));var s=Files.walk(folder)){
      for(var f:s.filter(f->Files.isRegularFile(f)&&!f.toString().endsWith(".lck")).toList()){z.putNextEntry(new ZipEntry(folder.relativize(f).toString().replace('\\','/')));Files.copy(f,z);z.closeEntry();}
    }
    System.exit(0);
  }
}
