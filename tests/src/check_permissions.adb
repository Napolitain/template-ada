with Ada.Text_IO;
with AUnit.Assertions;
with GNAT.Sockets;
with Security;

procedure Check_Permissions is
    package IO renames Ada.Text_IO;
    package Net renames GNAT.Sockets;
    use type Net.Socket_Type;

    function Can_Read return Boolean is
        File : IO.File_Type;
    begin
        IO.Open (File, IO.In_File, "alire.toml");
        IO.Close (File);
        return True;
    exception
        when IO.Use_Error | IO.Name_Error =>
            return False;
    end Can_Read;

    function Can_Bind (Mode : Net.Mode_Type) return Boolean is
        Socket : Net.Socket_Type := Net.No_Socket;
    begin
        Net.Create_Socket (Socket, Mode => Mode);
        Net.Bind_Socket (Socket, (Net.Family_Inet, Net.Loopback_Inet_Addr, 0));
        Net.Close_Socket (Socket);
        return True;
    exception
        when Net.Socket_Error =>
            if Socket /= Net.No_Socket then
                Net.Close_Socket (Socket);
            end if;
            return False;
    end Can_Bind;

    --  Only this task is restricted. AUnit and GNATcoverage retain their file access.
    task Probe is
        entry Check (Passed : out Boolean);
    end Probe;

    task body Probe is
        Status   : Security.Status;
        Baseline : constant Boolean :=
            Can_Read and then Can_Bind (Net.Socket_Stream) and then Can_Bind (Net.Socket_Datagram);
    begin
        Security.Apply (Status);
        Security.Report (Status);
        accept Check (Passed : out Boolean) do
            Passed :=
                Baseline
                and then (Status.ABI < 1 or else Status.Landlock = 1)
                and then Status.Seccomp in 0 .. 1
                and then Can_Read = (Status.ABI < 1)
                and then Can_Bind (Net.Socket_Stream) = (Status.ABI < 4 and then Status.Seccomp = 0)
                and then Can_Bind (Net.Socket_Datagram)
                         = (Status.ABI < 10 and then Status.Seccomp = 0);
        end Check;
    end Probe;

    Success : Boolean;
begin
    Probe.Check (Success);
    AUnit.Assertions.Assert (Success, "unexpected file, TCP or UDP permissions");
    AUnit.Assertions.Assert (Can_Read, "test runner should retain access");
end Check_Permissions;
