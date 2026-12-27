with Build_Mode;

function Profile_Training return Boolean is
begin
    return Build_Mode.Write_Profiles;
end Profile_Training;
